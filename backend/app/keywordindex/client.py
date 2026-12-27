from __future__ import annotations

import re
import unicodedata
from pathlib import PurePosixPath
from typing import Any

from sqlalchemy import text

from ..core.database import async_session_factory

MAX_MATCHES_PER_FILE = 3
CONTEXT_LINES = 2

# Bumped whenever doc_fts's schema/row-shape changes in a way that requires
# dropping and recreating the table (see core/database.py — FTS5 tables
# can't be altered in place). rebuild_check._check_keyword_schema_version()
# compares this against a stored setting to detect the change and trigger a
# full reindex, mirroring vectorstore.chunker.CHUNKING_VERSION's pattern.
KEYWORD_INDEX_SCHEMA_VERSION = 1

# The trigram tokenizer cannot match words shorter than 3 characters, so a
# query with such a word scans every stored row instead of using FTS MATCH.
_MIN_FTS_QUERY_LEN = 3

_HEADING = re.compile(r"#{1,6}\s")


def _parse_terms(query: str) -> list[str]:
    """Split a query into distinct lowercase words, keeping "quoted text" as one term."""
    normalized = unicodedata.normalize("NFC", query).lower()
    found = re.findall(r'"([^"]*[^"\s][^"]*)"|(\S+)', normalized)
    terms = (" ".join((quoted or word).split()) for quoted, word in found)
    return list(dict.fromkeys(terms))


def _line_score(line: str, terms: list[str]) -> float:
    """Count the distinct terms on a line, plus a half point for the exact phrase."""
    lowered = line.lower()
    count = sum(term in lowered for term in terms)
    if len(terms) > 1 and count == len(terms) and " ".join(terms) in lowered:
        return count + 0.5
    return count


def _search_lines(
    pages: list[tuple[int | None, list[str]]], terms: list[str]
) -> list[dict[str, Any]]:
    """Return one document's lines that contain the most terms, best first."""
    scored = [
        (score, page, lines, i)
        for page, lines in pages
        for i, line in enumerate(lines)
        if (score := _line_score(line, terms)) > 0
    ]
    most_terms = int(max((entry[0] for entry in scored), default=0))
    best = [entry for entry in scored if entry[0] >= most_terms]
    best.sort(key=lambda entry: -entry[0])
    return [
        {
            "line_number": i + 1,
            "line": lines[i].rstrip("\n"),
            "page": page,
            # Callers compare this with the lines they got to see what was left out.
            "document_matches": len(best),
            "context": [
                ln.rstrip("\n")
                for ln in lines[max(0, i - CONTEXT_LINES) : i + CONTEXT_LINES + 1]
            ],
        }
        for _, page, lines, i in best[:MAX_MATCHES_PER_FILE]
    ]


def _file_name_terms(path: str, terms: list[str]) -> set[str]:
    """Return the terms found in the file name, ignoring folders and extension."""
    # macOS can report Korean file names decomposed, while queries are composed.
    name = unicodedata.normalize("NFC", PurePosixPath(path).stem).lower()
    return {term for term in terms if term in name}


def _document_score(
    name_terms: set[str], pages: list[tuple[int | None, list[str]]], terms: list[str]
) -> float:
    """Rank a document by where its terms appear: file name, then headings, then body."""
    scores = [
        (_line_score(line, terms), _HEADING.match(line) is not None)
        for _, lines in pages
        for line in lines
    ]
    best_line = max((score for score, _ in scores), default=0)
    best_heading = max((score for score, heading in scores if heading), default=0)
    matching_lines = sum(score > 0 for score, _ in scores)
    has_phrase = len(terms) > 1 and best_line > len(terms)
    # Squaring favors one place with all the words over several with a few.
    return (
        3 * (len(name_terms) / len(terms)) ** 2
        + 2 * (best_heading / len(terms)) ** 2
        + 2 * has_phrase
        + (best_line / len(terms)) ** 2
        # This stays below 1, so repetition only separates similar documents.
        + matching_lines / (matching_lines + 5)
    )


def _fts_phrase(query: str) -> str:
    """Quote a raw query string as a single FTS5 phrase literal, so operators
    (AND/OR/NOT/-, etc.) and embedded quotes in the user's query are treated
    as plain text to match rather than FTS5 query syntax."""
    return '"' + query.replace('"', '""') + '"'


async def upsert_document(
    source_id: str, path: str, pages: list[tuple[int | None, str]]
) -> None:
    """Replace the stored row(s) for (source_id, path) with new content. FTS5
    virtual tables have no unique constraint to upsert against, so this is a
    delete-then-insert, same pattern as the vector store's document replace.

    ``pages`` is a list of (page_number, page_text) — a document with no page
    concept (Markdown) passes a single [(None, whole_text)] entry, matching
    today's one-row-per-document shape; a PDF passes one entry per physical
    page (including blank ones), so a keyword match's row always carries the
    page it came from."""
    async with async_session_factory() as session:
        await session.execute(
            text("DELETE FROM doc_fts WHERE source_id = :sid AND path = :path"),
            {"sid": source_id, "path": path},
        )
        for page, content in pages:
            await session.execute(
                text(
                    "INSERT INTO doc_fts (source_id, path, page, content) "
                    "VALUES (:sid, :path, :page, :content)"
                ),
                {"sid": source_id, "path": path, "page": page, "content": content},
            )
        await session.commit()


async def delete_document(source_id: str, path: str) -> None:
    async with async_session_factory() as session:
        await session.execute(
            text("DELETE FROM doc_fts WHERE source_id = :sid AND path = :path"),
            {"sid": source_id, "path": path},
        )
        await session.commit()


async def delete_source(source_id: str) -> None:
    async with async_session_factory() as session:
        await session.execute(
            text("DELETE FROM doc_fts WHERE source_id = :sid"), {"sid": source_id}
        )
        await session.commit()


async def query(source_ids: list[str], query_text: str) -> list[dict[str, Any]]:
    """Return matching lines from documents that contain every word of the query.

    Documents are ranked together across the given sources, and each one's
    lines stay next to each other. A file name can supply some of the words,
    but at least one of them has to appear in the content."""
    terms = _parse_terms(query_text)
    if not source_ids or not terms:
        return []

    placeholders = ", ".join(f":sid{i}" for i in range(len(source_ids)))
    params: dict[str, Any] = {f"sid{i}": sid for i, sid in enumerate(source_ids)}
    sql = (
        "SELECT source_id, path, page, content FROM doc_fts "
        f"WHERE source_id IN ({placeholders})"
    )
    # The words may be on different pages or in the file name, so SQL only
    # narrows to pages with any word, and the full check happens below.
    if all(len(term) >= _MIN_FTS_QUERY_LEN for term in terms):
        sql += " AND doc_fts MATCH :match"
        params["match"] = " OR ".join(_fts_phrase(term) for term in terms)

    async with async_session_factory() as session:
        rows = (await session.execute(text(sql), params)).all()

    documents: dict[tuple[str, str], list[tuple[int | None, str]]] = {}
    for row in rows:
        documents.setdefault((row.source_id, row.path), []).append(
            (row.page, row.content)
        )

    ranked: list[tuple[float, str, str, list[dict[str, Any]]]] = []
    for (source_id, path), contents in documents.items():
        name_terms = _file_name_terms(path, terms)
        lowered = [content.lower() for _, content in contents]
        found = {term for term in terms if any(term in page for page in lowered)}
        if not found or len(found | name_terms) < len(terms):
            continue
        pages = [(page, content.splitlines()) for page, content in contents]
        hits = _search_lines(pages, terms)
        score = _document_score(name_terms, pages, terms)
        ranked.append((score, path, source_id, hits))
    ranked.sort(key=lambda doc: (-doc[0], doc[1], doc[2]))

    return [
        {**hit, "path": path, "source_id": source_id}
        for _, path, source_id, hits in ranked
        for hit in hits
    ]
