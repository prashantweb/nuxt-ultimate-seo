export default defineEventHandler(async e => ({ method: e.method, body: e.method === 'POST' ? await readBody(e) : null }))
