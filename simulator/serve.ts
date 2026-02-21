const buildResult = await Bun.build({
  entrypoints: [`${import.meta.dir}/src/main.ts`],
  outdir: `${import.meta.dir}/dist`,
  target: "browser",
  minify: false,
})

if (!buildResult.success) {
  console.error("Build failed:", buildResult.logs)
  process.exit(1)
}

const server = Bun.serve({
  port: 3000,
  async fetch(req) {
    const url = new URL(req.url)
    let path = url.pathname === "/" ? "/index.html" : url.pathname

    // ビルド済みJSを返す
    if (path === "/src/main.ts") {
      const file = Bun.file(`${import.meta.dir}/dist/main.js`)
      return new Response(file, {
        headers: { "Content-Type": "application/javascript" },
      })
    }

    const file = Bun.file(`${import.meta.dir}${path}`)
    if (!(await file.exists())) {
      return new Response("Not Found", { status: 404 })
    }

    return new Response(file)
  },
})

console.log(`Simulator running at http://localhost:${server.port}`)
