from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_vectorstore_image_matches_the_chromadb_client():
    compose = (ROOT / "docker-compose.yml").read_text()
    image = re.search(r"image: chromadb/chroma:(\S+)", compose)
    client = re.search(
        r"^chromadb==(\S+)$", (ROOT / "backend" / "requirements.txt").read_text(), re.M
    )
    assert image is not None and client is not None
    assert image.group(1) == client.group(1)


def test_vectorstore_publishes_no_host_port_by_default():
    compose = (ROOT / "docker-compose.yml").read_text()
    service = compose.split("\n  vectorstore:\n", 1)[1].split("\n  backend:\n", 1)[0]
    assert "ports:" not in service
