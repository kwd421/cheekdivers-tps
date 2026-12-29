# Route export observability

Source-only amendment to the existing opt-in `PerformanceRoute` UI. This does not establish why recent completed real routes produced no newly observed local export.

## Visible build identity

The existing capture-status text now includes `빌드 game.js URL v=…`, using the `buildHash` already captured from the declared `game.js` script URL. It is a URL `v` fingerprint, not a hash of the loaded runtime bytes or a verification of the deployed bundle. Inline/unversioned scripts and an empty fingerprint display `확인 불가`, consistently with the existing export's unavailable-build interpretation.

The label is cached once at construction and rendered as ordinary text in the existing panel, so a normal accessibility read can identify the declared build without browser evaluation or a downloaded JSON file. Accessibility visibility in the actual browser has not been executed for this amendment.

## Persistent download feedback

- An eligible manual or existing deferred automatic call first stores `내려받기 요청됨 · 파일 저장 완료 미확인`.
- When the normal anchor click and existing cleanup-timer assignment return, it stores `내려받기 요청 전송 · 파일 저장 완료 미확인`.
- A synchronous exception stores `내려받기 요청 실패: … · 파일 저장 완료 미확인`. The exception's string message is limited to 160 UTF-16 code units, with a fixed fallback if no nonempty string message exists.
- These states are painted by `paintCaptureStatus()` alongside the original record/truncation/tail status. Record appends, route paints and capture closure no longer erase the latest request/error feedback. A subsequent authorized manual attempt replaces that feedback; cleanup alone does not clear it.

Returning from `anchor.click()` cannot confirm that the browser allowed a download, that a save dialog was accepted, or that a file exists. The panel deliberately reports request state and an unconfirmed file-save outcome. It neither diagnoses silent blocking nor claims saved/completed export success. Browser evaluation/event-listener failures and missing local files still require separate runtime evidence.

## Ownership, boundaries and cleanup

The existing opt-in creation path, manual button, download eligibility and export boundary guards are unchanged. Pause/suspension/stop/completion still need the recorded boundary before download becomes eligible. The constructor-owned automatic-attempt latch is still set before the existing zero-delay timer and is never reset; only complete, tail-closed, untruncated captures can schedule it. Its callback still verifies disposal, exact route ownership, completion, closed tail and zero drops. There are no added attempts, permissions, buttons, monitors or browser actions.

The normal export schema, records, route, metrics, clocks, filename, browser-chosen local destination and 30-second successful-request URL release are unchanged. An exception after object-URL allocation now invokes the existing `releaseDownload()` immediately if the route still owns that attempt's URL, so that URL is not retained until another click or disposal. An exception before allocation does not shorten a prior request's existing cleanup timer. Repeated manual downloads still release the previous URL; disposal still cancels the automatic timer, releases any download URL and removes the panel/listeners. No URL is retained by the status text.

This exception-cleanup change supersedes the older exception-retention description in `performance-route-contract.md`. The rest of that contract remains applicable.

Status additions are fixed-work display strings: the build label is cached once, request/error strings change only during an already eligible download call, and the error payload is bounded. Existing status paints do not traverse records or serialize export JSON. Export serialization remains only in the existing eligible manual/deferred download path, outside the walking workload.

## Verification limits

The route module passed `node --check`; the owned-file diff passed `git diff --check`. Read-only source inspection covered the route boundary, ownership and disposal paths. No tests, harness, simulation, game execution, browser/Mac access, build, commit or publication was performed. Actual accessibility output, synchronous error presentation and cleanup, browser download acceptance and saved-file verification remain unexecuted for this source change. There is no measured performance-improvement claim.
