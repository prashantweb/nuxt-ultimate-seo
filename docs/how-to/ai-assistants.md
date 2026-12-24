# Let an AI assistant read the checks

`mcp` is a small server for assistants that speak the Model Context Protocol. It can read one site and change nothing.

```json
{
  "mcpServers": {
    "seo": { "command": "npx", "args": ["nuxt-ultimate-seo", "mcp", "https://your-site.com"] }
  }
}
```

Where this goes depends on your assistant. It can then list pages, show problems, check one page and trace a redirect. It cannot open other sites.

Tested with the protocol itself, in both of its versions, not yet with every assistant. Tell us how yours does.
