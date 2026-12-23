#!/usr/bin/env node
// Stands in for Blender in the browser tests: reads the same job and writes a tiny picture.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const job = JSON.parse(readFileSync(process.argv.at(-1), 'utf8'))
if (!existsSync(job.glb) || !job.camera.matrix || !job.light.windows) process.exit(1)
console.log('progress 0.5 1')
writeFileSync(
  job.out,
  Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
    'base64',
  ),
)
console.log('progress 1')
