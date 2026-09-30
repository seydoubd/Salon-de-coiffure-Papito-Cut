"use server";
import type { CreateTicketInput } from "@/lib/validators/queue";
import { callNext, createTicket, setTicketStatus, startTicket } from "@/server/services/queue";
import { runAction } from "./run";

const revalidate = ["/file-attente"];

export async function createTicketAction(input: CreateTicketInput) {
  return runAction(
    "queue.manage",
    async (ctx) => {
      const t = await createTicket(ctx, input);
      return { id: t.id, number: t.number };
    },
    { revalidate },
  );
}

export async function callNextAction(employeeId: string) {
  return runAction(
    "queue.manage",
    async (ctx) => {
      const t = await callNext(ctx, employeeId);
      return { id: t.id, number: t.number };
    },
    { revalidate },
  );
}

export async function startTicketAction(id: string, employeeId: string) {
  return runAction(
    "queue.manage",
    async (ctx) => {
      await startTicket(ctx, id, employeeId);
      return null;
    },
    { revalidate },
  );
}

export async function setTicketStatusAction(id: string, status: "WAITING" | "DONE" | "LEFT") {
  return runAction(
    "queue.manage",
    async (ctx) => {
      await setTicketStatus(ctx, id, status);
      return null;
    },
    { revalidate },
  );
}
