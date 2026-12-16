# Sprint 1 test cases: Usman Shamoon

Test cases designed by Usman Shamoon for Sprint 1 (7 to 20 November 2026), taken from the Sprint 1 report (section 4.4). Status is as recorded in the report.

| ID | Title | Backlog | Priority |
| --- | --- | --- | --- |
| TID2 | Log in with a wrong password | User and Property Management UP-01 | High |
| TID3 | Log in with an unknown email | User and Property Management UP-01 | Medium |
| TID13 | Change password with the correct current password | User and Property Management UP-05 | Medium |
| TID14 | Change password with a wrong current password | User and Property Management UP-05 | Medium |
| TID23 | Log in with two-factor authentication | User and Property Management UP-10 | Medium |
| TID24 | Wrong or expired one-time code | User and Property Management UP-10 | Medium |
| TID33 | API documentation is available | Non-Functional Requirements NFR-06 | Medium |
| TID34 | Pull-request rules are enforced | Non-Functional Requirements NFR-06 | Medium |

## TID2: Log in with a wrong password

- **Epic Name and Backlog ID:** User and Property Management UP-01
- **Test Priority:** High
- **Test Designed By:** Usman Shamoon (S1-8)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a wrong password is refused and the error does not say which field was wrong.
- **Dependencies:** A Homeowner account exists and is active.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the login page. |  | The login form is shown. | Not run yet |
| 2 | Enter the correct email and a wrong password. | Email: homeowner01@example.com<br>Password: wrong-password | The values are accepted in the fields. | Not run yet |
| 3 | Press Sign in. |  | Login is refused. The message says Invalid email or password. No session is created. | Not run yet |

**Post condition:**  
1. The user stays on the login page.  
2. No session exists for this user.

## TID3: Log in with an unknown email

- **Epic Name and Backlog ID:** User and Property Management UP-01
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-8)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that an email with no account gets the same error as a wrong password.
- **Dependencies:** None.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the login page. |  | The login form is shown. | Not run yet |
| 2 | Enter an email that has no account and any password. | Email: nobody@example.com<br>Password: any-password | The values are accepted in the fields. | Not run yet |
| 3 | Press Sign in. |  | Login is refused with the same message as in TID2. | Not run yet |

**Post condition:**  
1. The user stays on the login page.

## TID13: Change password with the correct current password

- **Epic Name and Backlog ID:** User and Property Management UP-05
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-13)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that the password changes when the current password is right.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Enter the current and a new password and save. | Current: sample password; New: new sample password | A success message is shown. | Not run yet |
| 2 | Log out and log in with the new password. | New sample password | Login works. | Not run yet |

**Post condition:**  
1. The old password no longer works.

## TID14: Change password with a wrong current password

- **Epic Name and Backlog ID:** User and Property Management UP-05
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-13)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that the password does not change when the current password is wrong.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Enter a wrong current password and a new password. | Current: wrong password | An error is shown and nothing changes. | Not run yet |
| 2 | Log in with the old password. | Sample password | Login works. | Not run yet |

**Post condition:**  
1. The password is unchanged.

## TID23: Log in with two-factor authentication

- **Epic Name and Backlog ID:** User and Property Management UP-10
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-18)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that login asks for and accepts a valid one-time code.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Turn on two-factor authentication in Profile and Settings. | - | Two-factor authentication is on. | Not run yet |
| 2 | Log out, then log in with the password and a valid code. | Valid one-time code | A session is opened. | Not run yet |

**Post condition:**  
1. Two-factor authentication stays on.

## TID24: Wrong or expired one-time code

- **Epic Name and Backlog ID:** User and Property Management UP-10
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-18)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a wrong or expired code does not open a session.
- **Dependencies:** Two-factor authentication is on.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Log in with the password and a wrong code. | Code: 000000 | Login is refused. | Not run yet |
| 2 | Log in with an expired code. | Old code | Login is refused. | Not run yet |

**Post condition:**  
1. No session is opened.

## TID33: API documentation is available

- **Epic Name and Backlog ID:** Non-Functional Requirements NFR-06
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-23)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that the backend API is documented.
- **Dependencies:** Backend is running.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open /docs on the backend. | - | The page lists the auth, user, property and camera endpoints. | Not run yet |
| 2 | Call the login endpoint from the docs page. | Sample account | The call works. | Not run yet |

**Post condition:**  
1. The documentation matches the API.

## TID34: Pull-request rules are enforced

- **Epic Name and Backlog ID:** Non-Functional Requirements NFR-06
- **Test Priority:** Medium
- **Test Designed By:** Usman Shamoon (S1-23)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check the GitHub branch rules.
- **Dependencies:** Repository access.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Push a commit directly to main. | - | The push is refused. | Not run yet |
| 2 | Open a pull request without a review. | - | Merging is blocked until one approval. | Not run yet |

**Post condition:**  
1. Main stays protected.