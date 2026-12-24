from __future__ import annotations

import json

import backend.app.mcp.tools.search_documents as search_documents_module
import pytest
from backend.app.models.source import Source

pytestmark = pytest.mark.asyncio


@pytest.fixture
def index_calls(monkeypatch):
    """Fakes one source and an index that holds 40 matching documents."""
    calls: list[tuple] = []

    async def fake_query(source_ids, query_text, per_document):
        calls.append((source_ids, query_text, per_document))
        return [
            {
                "source_id": "s1",
                "path": f"{i}.md",
                "line_number": 1,
                "line": "hello keyword",
                "context": ["hello keyword"],
            }
            for i in range(40)
        ]

    async def fake_load(source_id):
        return [Source(id="s1", name="demo", type="local", path="/a")]

    monkeypatch.setattr(search_documents_module.keyword_client, "query", fake_query)
    monkeypatch.setattr(search_documents_module, "_load_sources", fake_load)
    return calls


async def test_search_documents_is_capped_by_default(index_calls):
    result = json.loads(await search_documents_module.search_documents_handler("kw"))

    per_document = search_documents_module.MATCHES_PER_DOCUMENT
    assert index_calls == [(["s1"], "kw", per_document)]
    assert len(result["matches"]) == search_documents_module.DEFAULT_MAX_RESULTS
    assert result["matches"][0]["source_name"] == "demo"
    assert result["total_documents"] == 40
    assert result["truncated"] is True


async def test_search_documents_accepts_a_larger_cap(index_calls):
    result = json.loads(
        await search_documents_module.search_documents_handler("kw", max_results=50)
    )

    assert len(result["matches"]) == 40
    assert result["truncated"] is False
