/**
 * There are two notes contracts since Dec 23 2026. The new one sells, books a payout it can't send as owed, and refunds a note
 * that gets no price. The one before it sells nothing any more in the app; it settles its open notes and pays its writers out.
 */
import type { MochlosNetwork } from "./network.js";

/** The new contract counts its notes from here, so that a number means one note only. The old one never got near it. */
export const SECOND_NOTES_FROM = 1001n;

export const oldNotes = (net: MochlosNetwork): string | undefined => (net.d as Record<string, string>).notes_old;
/** The new one first. */
export const notesContracts = (net: MochlosNetwork): string[] => [net.d.notes, oldNotes(net)].filter((id): id is string => !!id);
/** Where the note with this number is. */
export const notesContractOf = (net: MochlosNetwork, id: bigint): string => (id < SECOND_NOTES_FROM && oldNotes(net)) || net.d.notes;
