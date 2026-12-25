import type { Plugin } from 'vite';
export const ROOT: string;
export const STAND_INS: Record<string, string>;
export function resolveCar(spec: string, from: string): { file: string; name: string | null } | null;
export function noticeText(): string;
export function fontFiles(): { sheets: Record<string, string>; kit: Record<string, string> };
export function templateFiles(): string[];
export default function car(): Plugin;
