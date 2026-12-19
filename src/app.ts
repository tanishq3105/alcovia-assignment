import express from "express";
import toolsRouter from "./modules/tools/tools.route.js";
import { resetData } from "./modules/tools/tools.service.js";
import { ApiResponse } from "./utils/apiResponse.js";
import { errorHandler } from "./middleware/error-handler.middleware.js";

const app = express();

app.use(express.json());

app.get("/", (_req, res) => {
  res.json({ message: "Alcovia Tools API" });
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/tools", toolsRouter);
app.post("/reset", (_req, res) => {
  res.json(ApiResponse.success(resetData()));
});
app.use(errorHandler);

export default app;
