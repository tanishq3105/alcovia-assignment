import z from "zod";
import { RequestSchema } from "../modules/tools/tools.validation.js";


export type RequestPayload = z.infer<typeof RequestSchema>;
