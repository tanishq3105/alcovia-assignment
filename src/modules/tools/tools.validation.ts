import z from "zod";

export const RequestSchema = z.object({
  caller_id: z.string().min(1),
  role: z.enum(["teen", "parent", "coach"]),
  args: z.looseObject({}).optional().default({}),
});
