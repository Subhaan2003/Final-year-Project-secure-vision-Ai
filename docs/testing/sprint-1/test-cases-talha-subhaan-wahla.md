# Sprint 1 test cases: Talha Subhaan Wahla

Test cases designed by Talha Subhaan Wahla for Sprint 1 (7 to 20 November 2026), taken from the Sprint 1 report (section 4.4). Status is as recorded in the report.

| ID | Title | Backlog | Priority |
| --- | --- | --- | --- |
| TID1 | Log in with valid credentials | User and Property Management UP-01 | High |
| TID5 | Log out and session expiry | User and Property Management UP-01 | Medium |
| TID11 | Register a property | User and Property Management UP-04 | High |
| TID12 | Edit property details | User and Property Management UP-04 | High |
| TID17 | Reset password with a valid link | User and Property Management UP-07 | Medium |
| TID18 | Reset with unknown email or expired link | User and Property Management UP-07 | Medium |
| TID31 | Secure transport and input validation | Non-Functional Requirements NFR-03 | High |
| TID32 | Secrets never reach the clients | Non-Functional Requirements NFR-03 | High |

## TID1: Log in with valid credentials

- **Epic Name and Backlog ID:** User and Property Management UP-01
- **Test Priority:** High
- **Test Designed By:** Talha Subhaan Wahla (S1-5)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a Homeowner can log in with a correct email and password.
- **Dependencies:** A Homeowner account exists and is active (sample account).
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the login page (web) or login screen (mobile). |  | The login form is shown. | Not run yet |
| 2 | Enter the email of the sample Homeowner account. | Email: homeowner01@example.com | The email is accepted in the field. | Not run yet |
| 3 | Enter the password of the sample account. | Password: sample password | The password is hidden while typing. | Not run yet |
| 4 | Press Sign in. |  | A session is created. The Homeowner home screen opens. | Not run yet |

**Post condition:**  
1. The user is logged in as a Homeowner.  
2. The session has an expiry time.

## TID5: Log out and session expiry

- **Epic Name and Backlog ID:** User and Property Management UP-01
- **Test Priority:** Medium
- **Test Designed By:** Talha Subhaan Wahla (S1-5)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that logout ends the session and that an old token is refused.
- **Dependencies:** A user is logged in (TID1).
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Press Log out. |  | The login screen is shown. | Not run yet |
| 2 | Send a request with the old token (for example open a protected page). | Old session token | The request is refused with a session expired message. | Not run yet |
| 3 | Log in again and wait until the session timeout. | Timeout value 30 minutes | The next request is refused and the user must log in again. | Not run yet |

**Post condition:**  
1. The old token cannot be used again.

## TID11: Register a property

- **Epic Name and Backlog ID:** User and Property Management UP-04
- **Test Priority:** High
- **Test Designed By:** Talha Subhaan Wahla (S1-12)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a Homeowner can register a property and only they can see it.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open My Property, enter a name and address and save. | Name: Home 1; Address: sample address | The property is saved and shown. | Not run yet |
| 2 | Try to open the property as another Homeowner. | Account: homeowner02@example.com | Access is refused (403). | Not run yet |

**Post condition:**  
1. The property is linked to its owner only.

## TID12: Edit property details

- **Epic Name and Backlog ID:** User and Property Management UP-04
- **Test Priority:** High
- **Test Designed By:** Talha Subhaan Wahla (S1-12)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a Homeowner can edit the property details.
- **Dependencies:** A property exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Change the address and save. | New sample address | A success message is shown. | Not run yet |
| 2 | Reload the page. | - | The new address is shown. | Not run yet |

**Post condition:**  
1. The change is saved.

## TID17: Reset password with a valid link

- **Epic Name and Backlog ID:** User and Property Management UP-07
- **Test Priority:** Medium
- **Test Designed By:** Talha Subhaan Wahla (S1-15)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a forgotten password can be reset.
- **Dependencies:** The account exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Request a reset for the registered email. | Email: homeowner01@example.com | A neutral message is shown and the email is sent. | Not run yet |
| 2 | Open the link within 15 minutes and set a new password. | New sample password | The password changes; the old one stops working. | Not run yet |

**Post condition:**  
1. The user can log in with the new password.

## TID18: Reset with unknown email or expired link

- **Epic Name and Backlog ID:** User and Property Management UP-07
- **Test Priority:** Medium
- **Test Designed By:** Talha Subhaan Wahla (S1-15)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that reset does not leak accounts and that old links fail.
- **Dependencies:** None.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Request a reset for an unknown email. | Email: unknown@example.com | The same neutral message is shown. | Not run yet |
| 2 | Open a reset link after 15 minutes. | Expired link | The link is refused. | Not run yet |

**Post condition:**  
1. No password is changed.

## TID31: Secure transport and input validation

- **Epic Name and Backlog ID:** Non-Functional Requirements NFR-03
- **Test Priority:** High
- **Test Designed By:** Talha Subhaan Wahla (S1-22)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check HTTPS and backend input validation.
- **Dependencies:** None.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the web application with http://. | http:// address | The browser is redirected to https://. | Not run yet |
| 2 | Send a name containing script text. | &lt;script&gt; text | The request is rejected by validation. | Not run yet |

**Post condition:**  
1. No unsafe data is stored.

## TID32: Secrets never reach the clients

- **Epic Name and Backlog ID:** Non-Functional Requirements NFR-03
- **Test Priority:** High
- **Test Designed By:** Talha Subhaan Wahla (S1-22)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that API responses carry no camera secrets.
- **Dependencies:** A camera exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the camera list API response. | - | No RTSP URL or password fields exist. | Not run yet |
| 2 | Check the browser network tab on the camera pages. | - | No credentials are sent. | Not run yet |

**Post condition:**  
1. Secrets stay on the server.
