# Security policy

## Supported versions

plotomics is released from a single tag across npm, PyPI and r-universe, and the
JavaScript, R and Python packages always share a version. Only the most recent
release receives security fixes.

| Version | Supported |
| ------- | --------- |
| 0.2.x   | Yes       |

## Reporting a vulnerability

Please report security issues privately, not in a public issue.

Use GitHub's [private vulnerability
reporting](https://github.com/samuelbharti/plotomics/security/advisories/new).
The report then stays visible only to the maintainer until a fix is available.

Please include what the issue is, how to reproduce it, which package and version
you were using (npm, PyPI or r-universe), and what an attacker could achieve.

You should get an acknowledgement within a week. This is a small,
single-maintainer project, so please be patient with the fix timeline; if the
issue is being actively exploited, say so clearly and it will be prioritised.

## Scope

plotomics renders data you give it in a browser context. The most likely class of
issue is one where untrusted input, such as gene labels, sample names, tooltip
content or an igv.js config, reaches the DOM in a way that allows script
injection. Reports of that kind are in scope and welcome.

Vulnerabilities in the bundled upstream engines (igv.js, sigma, regl) are best
reported to those projects directly. A report of one here is tracked until
plotomics ships the upgraded engine.
