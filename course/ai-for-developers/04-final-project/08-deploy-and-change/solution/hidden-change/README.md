# Reference solution of the hidden change

These files are the reference solution of the hidden change described in
`checks/hidden-change/task.md`. They are an overlay: copy them on top of
`checks/reference/`, which holds the contract v2, to get the repository after
the hidden change, with the contract v3 (the shape in
`checks/data/openapi.expected.v3.json`). No check reads these files.

They live outside `checks/` on purpose. The workspace ships all of `checks/` to
every command check, and learner code runs inside those checks, so anything
kept there could be read or copied by the solution being graded.
