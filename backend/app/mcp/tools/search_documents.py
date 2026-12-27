import json
from typing import Any

from sqlalchemy import text

from ...core.database import async_session_factory
from ...keywordindex import client as keyword_client
from ...models.source import Source

DEFAULT_MAX_RESULTS = 30


async def search_sources(
    sources: list[Source], query: str, limit: int
) -> dict[str, Any]:
    """Search the keyword index of all given sources and keep the best matches.

    Shared by the MCP tool and the REST endpoint. No source is contacted here,
    because the indexer has already stored every document's text."""
    names = {source.id: source.name for source in sources}
    hits = await keyword_client.query(list(names), query)
    return {
        "matches": [
            {**hit, "source_name": names[hit["source_id"]]} for hit in hits[:limit]
        ],
        "total_documents": len({(hit["source_id"], hit["path"]) for hit in hits}),
        "truncated": len(hits) > limit,
        "warnings": [],
    }


async def _load_sources(source_id: str | None) -> list[Source]:
    async with async_session_factory() as session:
        if source_id:
            rows = (
                (
                    await session.execute(
                        text("SELECT * FROM source WHERE id = :id"), {"id": source_id}
                    )
                )
                .mappings()
                .all()
            )
        else:
            rows = (
                (await session.execute(text("SELECT * FROM source"))).mappings().all()
            )

    if source_id and not rows:
        raise ValueError(f"Source not found: {source_id}")
    return [Source.from_row(dict(r)) for r in rows]


async def search_documents_handler(
    query: str, source_id: str | None = None, max_results: int | None = None
) -> str:
    """Search documents (Markdown or PDF) for keywords and return matching lines with context.

    A document matches when it contains every word of the query, in any order.
    The best documents come first, with up to 3 lines each. Use read_document
    for the full text. "truncated" is true when max_results cut the list, and
    "total_documents" counts every matching document. "document_matches" is
    the number of matching lines in that document, including those left out.

    Args:
        query: Search keywords (case-insensitive substring match). Put double
            quotes around words that must appear together, e.g. "docker proxy".
        source_id: Optional source UUID to limit search scope.
        max_results: Maximum number of matching lines to return (default 30).
    """
    sources = await _load_sources(source_id)
    limit = max(1, max_results or DEFAULT_MAX_RESULTS)
    result = await search_sources(sources, query, limit)
    return json.dumps({"query": query, **result}, ensure_ascii=False)
