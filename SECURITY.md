# Security policy

## Supported versions
Fixes go into the latest release on npm. Please upgrade before reporting.

## Reporting a vulnerability
Please [report it privately on GitHub](https://github.com/azimfakhri/af-image-optimizer/security/advisories/new), not in a public issue. Include the version, the browser, and a way to reproduce it (a sample file helps, if it's safe to share).

This is a volunteer project, so there's no guaranteed response time.

## What counts
This project promises that images are processed on the device and that metadata is removed. These are in scope:
- Image data or metadata leaving the device through this project's code
- Metadata surviving in an output that's reported as having it removed
- Malicious image files that break out of the worker, or run code in the page
- Weaknesses in the published package, the site's headers or the release process

Vulnerabilities in a bundled codec (libheif, libaom and others) are welcome too, but may need fixing upstream first.

Out of scope: what a site does with images after an embed or integration hands them over, and a device running out of memory on very large images.
