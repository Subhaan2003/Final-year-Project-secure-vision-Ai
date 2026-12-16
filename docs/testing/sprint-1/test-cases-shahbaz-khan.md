# Sprint 1 test cases: Shahbaz Khan

Test cases designed by Shahbaz Khan for Sprint 1 (7 to 20 November 2026), taken from the Sprint 1 report (section 4.4). Status is as recorded in the report.

| ID | Title | Backlog | Priority |
| --- | --- | --- | --- |
| TID4 | Deactivated account cannot log in | User and Property Management UP-01, UP-02 | High |
| TID6 | Create a Homeowner account | User and Property Management UP-02 | High |
| TID8 | Deactivate a Homeowner account | User and Property Management UP-02 | High |
| TID21 | Reactivate a Homeowner account | User and Property Management UP-09 | Medium |
| TID22 | Reactivation is recorded | User and Property Management UP-09 | Medium |
| TID25 | Add a camera | Camera Management CM-01 | High |
| TID26 | Add a camera with missing details | Camera Management CM-01 | High |
| TID27 | Edit a camera | Camera Management CM-02 | Medium |
| TID28 | Remove a camera | Camera Management CM-02 | Medium |

## TID4: Deactivated account cannot log in

- **Epic Name and Backlog ID:** User and Property Management UP-01, UP-02
- **Test Priority:** High
- **Test Designed By:** Shahbaz Khan (S1-7)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a deactivated Homeowner cannot log in, even with the right password.
- **Dependencies:** TID8 has deactivated the sample account.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the login page. |  | The login form is shown. | Not run yet |
| 2 | Enter the correct email and password of the deactivated account. | Email: homeowner02@example.com<br>Password: sample password | The values are accepted in the fields. | Not run yet |
| 3 | Press Sign in. |  | Login is refused with the same message as in TID2. No session is created. | Not run yet |

**Post condition:**  
1. The deactivated user has no session.

## TID6: Create a Homeowner account

- **Epic Name and Backlog ID:** User and Property Management UP-02
- **Test Priority:** High
- **Test Designed By:** Shahbaz Khan (S1-7)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that an Administrator can create a Homeowner account with valid data.
- **Dependencies:** An Administrator is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the user management screen and choose Add Homeowner. |  | The new account form is shown. | Not run yet |
| 2 | Enter valid details. | Name: Sample Homeowner<br>Email: homeowner03@example.com<br>Password: sample password | The values are accepted in the fields. | Not run yet |
| 3 | Press Save. |  | The account is created with the HOMEOWNER role. A success message is shown. | Not run yet |
| 4 | Open the audit log. |  | An entry for the new account exists with the Administrator and the time. | Not run yet |

**Post condition:**  
1. A new active Homeowner account exists.  
2. The audit log has a record of the action.

## TID8: Deactivate a Homeowner account

- **Epic Name and Backlog ID:** User and Property Management UP-02
- **Test Priority:** High
- **Test Designed By:** Shahbaz Khan (S1-7)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that an Administrator can deactivate an account and that the action is recorded.
- **Dependencies:** An Administrator is logged in. homeowner02@example.com exists and is active.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the user list and find the account. | Email: homeowner02@example.com | The account is shown as Active. | Not run yet |
| 2 | Choose Deactivate and confirm. |  | The status changes to Deactivated. | Not run yet |
| 3 | Open the audit log. |  | An entry for the deactivation exists with the Administrator and the time. | Not run yet |

**Post condition:**  
1. The account is deactivated and still stored.  
2. TID4 can now be run.

## TID21: Reactivate a Homeowner account

- **Epic Name and Backlog ID:** User and Property Management UP-09
- **Test Priority:** Medium
- **Test Designed By:** Shahbaz Khan (S1-17)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a deactivated account can be reactivated.
- **Dependencies:** An account is deactivated.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Open the account and choose Reactivate. | Account: homeowner02@example.com | The status changes to Active. | Not run yet |
| 2 | Log in with that account. | Sample password | Login works. | Not run yet |

**Post condition:**  
1. The account is active.

## TID22: Reactivation is recorded

- **Epic Name and Backlog ID:** User and Property Management UP-09
- **Test Priority:** Medium
- **Test Designed By:** Shahbaz Khan (S1-17)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that reactivation is written to the audit log.
- **Dependencies:** An account is deactivated.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Reactivate the account. | Account: homeowner02@example.com | The account is active. | Not run yet |
| 2 | Open the audit log. | - | An entry shows the reactivation, the Administrator and the time. | Not run yet |

**Post condition:**  
1. The action is traceable.

## TID25: Add a camera

- **Epic Name and Backlog ID:** Camera Management CM-01
- **Test Priority:** High
- **Test Designed By:** Shahbaz Khan (S1-19)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a camera can be added and its secrets are hidden.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Add a camera with a name and RTSP details. | Name: Gate; sample RTSP URL | The camera is saved and listed. | Not run yet |
| 2 | Open the camera details in the web application. | - | The RTSP URL and password are not shown. | Not run yet |

**Post condition:**  
1. The camera is linked to the property.

## TID26: Add a camera with missing details

- **Epic Name and Backlog ID:** Camera Management CM-01
- **Test Priority:** High
- **Test Designed By:** Shahbaz Khan (S1-19)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Usman Shamoon (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that required fields are validated.
- **Dependencies:** Homeowner is logged in.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Save the form without an RTSP URL. | RTSP URL: empty | A validation message is shown. | Not run yet |
| 2 | Save the form without a name. | Name: empty | A validation message is shown and nothing is saved. | Not run yet |

**Post condition:**  
1. No camera is added.

## TID27: Edit a camera

- **Epic Name and Backlog ID:** Camera Management CM-02
- **Test Priority:** Medium
- **Test Designed By:** Shahbaz Khan (S1-20)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Talha Subhaan Wahla (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that camera details can be edited.
- **Dependencies:** A camera exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Change the camera name and save. | Name: Front Gate | A success message is shown. | Not run yet |
| 2 | Open the camera list. | - | The new name is shown. | Not run yet |

**Post condition:**  
1. The change is saved.

## TID28: Remove a camera

- **Epic Name and Backlog ID:** Camera Management CM-02
- **Test Priority:** Medium
- **Test Designed By:** Shahbaz Khan (S1-20)
- **Test Design Date:** 18 November 2026
- **Test Executed by:** Muhammad Talha (planned, Sprint 2)
- **Test Executed Date:** Planned for Sprint 2
- **Description:** Check that a removed camera is no longer used.
- **Dependencies:** A camera exists.
- **Selenium Web Driver Test created:** No (planned for Sprint 2)

| Step | Test step | Test data | Expected result | Actual result |
| --- | --- | --- | --- | --- |
| 1 | Remove the camera and confirm. | Camera: Gate | The camera leaves the list. | Not run yet |
| 2 | Open the live view. | - | The camera is not shown. | Not run yet |

**Post condition:**  
1. Old events stay by the retention rule.
