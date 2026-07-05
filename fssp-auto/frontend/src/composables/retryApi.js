export async function retryApi(fn, maxRetries = 3, baseDelay = 500) {
  let lastErr = null

  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      const status = err.response?.status

      if (status >= 500 && i < maxRetries - 1) {
        const delay = baseDelay * Math.pow(2, i)
        await new Promise(r => setTimeout(r, delay))
        continue
      }

      throw err
    }
  }

  throw lastErr
}
