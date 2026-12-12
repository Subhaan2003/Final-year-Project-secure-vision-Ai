"""UP-04 properties, with property isolation between Homeowners."""

from fastapi.testclient import TestClient

from tests.conftest import API, Account, login, make_property


def test_register_list_and_edit_properties(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    home = make_property(client, headers, "Home")
    make_property(client, headers, "Parents' house")
    items = client.get(f"{API}/properties", headers=headers).json()["items"]
    assert [p["name"] for p in items] == ["Home", "Parents' house"]
    res = client.patch(f"{API}/properties/{home['id']}", headers=headers, json={"city": "Karachi"})
    assert res.status_code == 200 and res.json()["city"] == "Karachi" and res.json()["name"] == "Home"


def test_property_validation(client: TestClient, homeowner: Account) -> None:
    res = client.post(f"{API}/properties", headers=login(client, homeowner),
                      json={"name": "H", "address": "x", "city": "", "extra": 1})
    fields = res.json()["error"]["details"]["fields"]
    assert res.status_code == 422
    assert fields["name"] == "Enter a name (at least 2 characters), e.g. “Home”."
    assert fields["address"] == "Enter the street address."
    assert fields["city"] == "Enter the city."
    assert "extra" in fields


def test_homeowners_only_see_their_own_properties(client: TestClient, homeowner: Account,
                                                  other_homeowner: Account) -> None:
    mine = make_property(client, login(client, homeowner))
    theirs = login(client, other_homeowner)
    assert client.get(f"{API}/properties", headers=theirs).json()["items"] == []
    assert client.get(f"{API}/properties/{mine['id']}", headers=theirs).status_code == 404
    assert client.patch(f"{API}/properties/{mine['id']}", headers=theirs, json={"city": "X City"}).status_code == 404
    assert client.get(f"{API}/properties/not-a-uuid", headers=theirs).status_code == 404


def test_there_is_no_property_delete(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    home = make_property(client, headers)
    assert client.delete(f"{API}/properties/{home['id']}", headers=headers).status_code in (404, 405)
