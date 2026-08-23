"""Minimal self-check for server.py - no framework, just asserts.
Run: python3 crawler/test_server.py
"""
from server import parse_crawl_output


def test_parse_crawl_output():
    # Real case: crawl_agent.py logs progress lines before its JSON result.
    stdout = 'crawling...\nfound 3 pages\n{"success": true, "title": "Example"}\n'
    result = parse_crawl_output(stdout)
    assert result == {"success": True, "title": "Example"}, result

    # Failure result is still valid JSON - caller decides the HTTP status.
    result = parse_crawl_output('{"success": false, "error": "boom"}')
    assert result == {"success": False, "error": "boom"}, result

    # No JSON line at all (crashed before printing anything).
    assert parse_crawl_output("Traceback (most recent call last):\n...") is None

    # A JSON-shaped line that isn't the crawler's result format (no
    # "success" key) must not be mistaken for it.
    assert parse_crawl_output('{"unrelated": true}') is None


if __name__ == "__main__":
    test_parse_crawl_output()
    print("OK")
