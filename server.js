import path from "node:path";
import express from "express";
import { router as apiRouter } from "./src/routes.js";
import { seedIfEmpty } from "./src/seed.js";

const PORT = Number(process.env.PORT || 3000);
const app = express();

// Auto-seed demo Wah Cantt/Rawalpindi data if DB is empty
seedIfEmpty();

app.use(express.json({ limit: "2mb" }));
app.use("/uploads", express.static(path.resolve("uploads")));
app.use("/api", apiRouter);
app.use(express.static(path.resolve("public")));

app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.resolve("public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Naya Shehr server running at http://localhost:${PORT}`);
});
