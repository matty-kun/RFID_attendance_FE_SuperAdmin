# Changelog

All notable changes to the Presnt Super Admin Web App are documented in this file.

## [0.9.0] - 2026-12-10

### Features
- Added Excused Students drawer on every Event Day card with session selection, reason presets, Paste/Excel/CSV fuzzy matching, roster search, and undo.
- Added 90° Rotate Left / Rotate Right controls to `ImageCropModal` with rotated drag clamping.
- Added Year Level filter (`All Years`, `1st`–`4th Year`) beside Course filter on the Students page.
- Overhauled Rapid Card Scanner with A–Z last-name sorting, Course filter pills, Skip button, and full-height scrollable `Next in line` queue.
- Upgraded Bulk Photo Import with Select Folder, recursive folder drag-and-drop, Google Drive setup guide, magic-byte detection for extensionless Drive photos, parallel scanning, and skip-existing-avatars default.
- Added app version display (`v0.9.0`) in the UtilityRail account popover.

### Fixes
- Added `StudentAvatar` with lazy loading, auto-retry, and purple `DefaultAvatar` fallback to eliminate broken-image icons.
- Improved fuzzy name matching (`V.` middle initial, `John`/`Jhon` transpositions, lowercase `lll` → Roman `III`).
- Removed legacy `BSBA` course from cached custom courses and import template.
