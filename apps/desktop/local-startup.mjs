export async function waitForLocalStartup(starting, timeoutMs = 60_000) {
  let deadline;
  try {
    await Promise.race([Promise.resolve(starting).catch(error => {
      throw new Error("This computer's background server is unavailable. Restart the app and try again.", { cause: error });
    }), new Promise((_, reject) => {
      deadline = setTimeout(() => reject(new Error("This computer is still starting. Try again shortly.")), timeoutMs);
    })]);
  } finally {
    clearTimeout(deadline);
  }
}
