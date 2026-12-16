# Sprint 1 backlog

Sprint 1 ran from 7 to 20 November 2026. Tasks, owners and hours as recorded in the Sprint 1 report and on the Jira board (project KAN).

| SP-ID | Task Name | Related Product Backlog ID | Assigned To | Status | Estimated Effort (Hours) | Actual Effort (Hours) | Comments |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1-1 | Set up GitHub repository, branches and pull-request rules | N/A (technical set-up) | Muhammad Talha | Completed | 4 | 4 | Repository and branch rules set up |
| S1-2 | Set up Jira project, epics and Sprint 1 board | N/A (technical set-up) | Usman Shamoon | Completed | 6 | 5 | Jira board ready; supervisor added |
| S1-3 | Create FastAPI backend skeleton | N/A (technical set-up) | Talha Subhaan Wahla | Completed | 8 | 9 | FastAPI skeleton running |
| S1-4 | Set up PostgreSQL and design the initial schema for users and roles | UP-01, UP-02, UP-03 | Muhammad Talha | Completed | 10 | 11 | Users, roles and audit log tables created |
| S1-5 | Implement login and session handling in the backend | UP-01 | Talha Subhaan Wahla | Completed | 16 | 18 | Login, logout and session expiry done |
| S1-6 | Implement role-based access (Administrator and Homeowner) | UP-03 | Muhammad Talha | Completed | 10 | 9 | Role check added on all routes |
| S1-7 | Implement Homeowner account management API | UP-02 | Shahbaz Khan | Completed | 8 | 8 | Create, update and deactivate done |
| S1-8 | Create web application scaffolding and login page | UP-01 | Usman Shamoon | Completed | 12 | 13 | Web login page done |
| S1-9 | Create mobile application scaffolding and login screen | UP-01 | Shahbaz Khan | Completed | 10 | 12 | Expo set-up took longer than planned |
| S1-10 | Integrate web and mobile login with the backend | UP-01 | Shahbaz Khan | Completed | 6 | 6 | Web and mobile connected to backend |
| S1-11 | Prepare and run test cases for login and role-based access | UP-01, UP-03 | Usman Shamoon | In Progress | 6 | 3 | Test cases written by all members; execution moved to Sprint 2 |
| S1-12 | Implement property registration and editing (API and page) | UP-04 | Talha Subhaan Wahla | Completed | 8 | 9 | Property linked to its owner |
| S1-13 | Implement profile update and change password | UP-05 | Usman Shamoon | Completed | 4 | 4 | Current password required |
| S1-14 | Implement platform settings page and API | UP-06 | Muhammad Talha | Completed | 6 | 6 | Changes written to audit log |
| S1-15 | Implement forgot password with email reset link | UP-07 | Talha Subhaan Wahla | Completed | 4 | 5 | Link expires after 15 minutes |
| S1-16 | Implement account lock after failed logins | UP-08 | Muhammad Talha | Completed | 4 | 4 | Lock after 5 failures |
| S1-17 | Implement reactivation of Homeowner accounts | UP-09 | Shahbaz Khan | Completed | 3 | 3 | Audited |
| S1-18 | Implement two-factor authentication | UP-10 | Usman Shamoon | Completed | 8 | 10 | One-time code library took time |
| S1-19 | Implement add camera with secure credential storage | CM-01 | Shahbaz Khan | Completed | 8 | 9 | Credentials encrypted; not sent to clients |
| S1-20 | Implement edit and remove camera | CM-02 | Shahbaz Khan | Completed | 5 | 5 | Events kept by retention rule |
| S1-21 | Implement camera connection test | CM-03 | Muhammad Talha | Completed | 6 | 7 | Clear failure messages |
| S1-22 | Apply security baseline (HTTPS, input validation, secrets kept server-side) | NFR-03 | Talha Subhaan Wahla | Completed | 4 | 4 | Checked by review |
| S1-23 | Set up code structure, API documentation and pull-request reviews | NFR-06 | Usman Shamoon | Completed | 4 | 3 | Swagger docs available |

Total: 23 tasks, 160 hours estimated, 167 hours actual.