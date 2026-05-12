---
title: "Daily Learning"
tags: [learning, daily]
created: 2026-01-01
---

# Daily Learning

This file is auto-managed by `scripts/learning-agent.js` (orchestrated by
`scripts/generate-daily-learning.js`). It picks one new topic to learn each
morning, scoped to your interests and filtered against everything already
covered in `wiki/learning/`.

When the launchd job (`scripts/daily-learning.plist.example`) is loaded, new
topics get **prepended** here so the most recent day is always at the top.
Past topics are preserved.

To trigger a fresh run manually:

```bash
node scripts/generate-daily-learning.js
```
