#!/bin/bash
set -e

# 1. Add all changes
git add .

# 2. Commit with a timestamp (if there are staged changes)
if ! git diff --cached --quiet; then
  timestamp=$(date "+%Y-%m-%d %H:%M:%S")
  git commit -m "Update: $timestamp"
else
  echo "ℹ️ No new changes to commit."
fi

# 3. Push to GitHub
echo "🚀 Uploading to GitHub..."
git push -u origin main

echo "✅ Done! Your changes are live."
echo "🌍 Visit: https://harryscons.github.io/bamaci2027/"
