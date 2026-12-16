# Sprint 1 test cases: Muhammad Talha

Test cases designed by Muhammad Talha for Sprint 1 (7 to 20 November 2026), taken from the Sprint 1 report (section 4.4). Status is as recorded in the report.

| ID | Title | Backlog | Priority |
| --- | --- | --- | --- |
| TID7 | Create an account with an email that is already used | User and Property Management UP-02 | Medium |
| TID9 | Homeowner cannot open Administrator functions | User and Property Management UP-03 | High |
| TID10 | Request without a session is refused | User and Property Management UP-03 | High |
| TID15 | Change a platform setting | User and Property Management UP-06 | Medium |
| TID16 | Homeowner cannot change platform settings | User and Property Management UP-06 | Medium |
| TID19 | Account locks after failed logins | User and Property Management UP-08 | Medium |
| TID20 | Administrator unlocks an account | User and Property Management UP-08 | Medium |
| TID29 | Camera connection test succeeds | Camera Management CM-03 | High |
| TID30 | Camera connection test fails | Camera Management CM-03 | High |

## TID7: Create an account with an email that is already used

- **Epic Name and Backlog ID:** User and Property Management UP-02
- **Test Priority:** Medium
- **Test Designed By:** Muhammad Talha (S1-4)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that the system refuses a second account with the same email.
- **Dependencies:** homeowner03@example.com already exists (TID6).
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the Add Homeowner form. |  | The form is shown. | Not run yet |
| 2 | Enter the email of the existing account and other valid details. | Email: homeowner03@example.com | The values are accepted in the fields. | Not run yet |
| 3 | Press Save. |  | The system refuses it and shows Email already used. No new account is created. | Not run yet |

**Post condition:**  
1. The number of accounts has not changed.

## TID9: Homeowner cannot open Administrator functions

- **Epic Name and Backlog ID:** User and Property Management UP-03
- **Test Priority:** High
- **Test Designed By:** Muhammad Talha (S1-6)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a Homeowner is refused when calling an Administrator function.
- **Dependencies:** A Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Try to open the Admin user management page by its address. | Page: admin users page | The page is not shown. The user sees a not allowed message. | Not run yet |
| 2 | Send the create account request with the Homeowner token. | Token of the Homeowner | The backend answers 403. | Not run yet |
| 3 | Open the audit log as an Administrator. |  | An access denied record exists for this attempt. | Not run yet |

**Post condition:**  
1. No account was created.  
2. The refusal is recorded.

## TID10: Request without a session is refused

- **Epic Name and Backlog ID:** User and Property Management UP-03
- **Test Priority:** High
- **Test Designed By:** Muhammad Talha (S1-6)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a protected request without a valid token is refused.
- **Dependencies:** None.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Send a protected request with no token. | No token | The backend answers 401. | Not run yet |
| 2 | Send the same request with a made-up token. | Token: not-a-real-token | The backend answers 401. | Not run yet |

**Post condition:**  
1. No data was returned.

## TID15: Change a platform setting

- **Epic Name and Backlog ID:** User and Property Management UP-06
- **Test Priority:** Medium
- **Test Designed By:** Muhammad Talha (S1-14)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that an Administrator can change a platform setting.
- **Dependencies:** Administrator is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open Platform Settings, set the default retention to 30 days and save. | Retention: 30 days | The setting is saved. | Not run yet |
| 2 | Open the audit log. | - | An entry shows the change, the Administrator and the time. | Not run yet |

**Post condition:**  
1. The new setting is in use.

## TID16: Homeowner cannot change platform settings

- **Epic Name and Backlog ID:** User and Property Management UP-06
- **Test Priority:** Medium
- **Test Designed By:** Muhammad Talha (S1-14)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a Homeowner is refused when changing platform settings.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the Platform Settings page by its address. | Page: admin settings | A not allowed message is shown. | Not run yet |
| 2 | Send the update request with the Homeowner token. | Token of the Homeowner | The backend answers 403. | Not run yet |

**Post condition:**  
1. No setting is changed.

## TID19: Account locks after failed logins

- **Epic Name and Backlog ID:** User and Property Management UP-08
- **Test Priority:** Medium
- **Test Designed By:** Muhammad Talha (S1-16)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that 5 failed logins lock the account.
- **Dependencies:** The account is active.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Enter a wrong password 5 times. | Wrong password | An account locked message is shown. | Not run yet |
| 2 | Log in with the correct password. | Sample password | The account stays locked for 15 minutes. | Not run yet |

**Post condition:**  
1. The lock is recorded in the audit log.

## TID20: Administrator unlocks an account

- **Epic Name and Backlog ID:** User and Property Management UP-08
- **Test Priority:** Medium
- **Test Designed By:** Muhammad Talha (S1-16)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that an Administrator can unlock a locked account.
- **Dependencies:** An account is locked.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the locked account and choose Unlock. | Account: homeowner01@example.com | The status changes to Active. | Not run yet |
| 2 | Log in with the correct password. | Sample password | Login works. | Not run yet |

**Post condition:**  
1. The account is active again.

## TID29: Camera connection test succeeds

- **Epic Name and Backlog ID:** Camera Management CM-03
- **Test Priority:** High
- **Test Designed By:** Muhammad Talha (S1-21)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Shahbaz Khan (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check the connection test for a reachable camera.
- **Dependencies:** A camera exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Choose Test connection. | Reachable sample camera | Success is shown. | Not run yet |
| 2 | Read the result message. | - | No credentials or RTSP URL are shown. | Not run yet |

**Post condition:**  
1. The camera is marked reachable.

## TID30: Camera connection test fails

- **Epic Name and Backlog ID:** Camera Management CM-03
- **Test Priority:** High
- **Test Designed By:** Muhammad Talha (S1-21)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check the failure messages of the connection test.
- **Dependencies:** A camera exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Test with a wrong camera password. | Wrong password | A clear failure message is shown. | Not run yet |
| 2 | Test with an unreachable address. | Wrong IP address | A No response message is shown. | Not run yet |

**Post condition:**  
1. No secret is shown.
