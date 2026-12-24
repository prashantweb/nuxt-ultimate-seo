# Security

Please report a weakness in private: open the Security tab of this repository and choose "Report a vulnerability". Do not open a public issue for it.

Useful to know: the version, what an attacker could do, and the steps to repeat it.

Only the latest release gets fixes.

## What is looked at with care

- Redirects that could lead visitors to a site you did not allow
- Patterns that could keep the server busy
- The 404 log, which is closed unless you set a secret
- The development panel, which answers only on your own computer
- Imported WordPress files, which are treated as untrusted
