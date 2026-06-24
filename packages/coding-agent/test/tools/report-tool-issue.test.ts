import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import {
	__resetAutoQaFlushStateForTests,
	flushGrievances,
	isAutoQaEnabled,
} from "@oh-my-pi/pi-coding-agent/tools/report-tool-issue";
import { mockFetch } from "../helpers/fetch-mock";

function openTempDb(): Database {
	const db = new Database(":memory:");
	db.run(`
		CREATE TABLE IF NOT EXISTS grievances (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			model TEXT NOT NULL,
			version TEXT NOT NULL,
			tool TEXT NOT NULL,
			report TEXT NOT NULL,
			pushed INTEGER NOT NULL DEFAULT 0
		);
	`);
	return db;
}

function insertGrievance(db: Database, tool: string, report: string): number {
	const info = db
		.prepare("INSERT INTO grievances (model, version, tool, report) VALUES (?, ?, ?, ?)")
		.run("test-model", "test-version", tool, report);
	return Number(info.lastInsertRowid);
}

function selectIds(db: Database): number[] {
	return (db.prepare("SELECT id FROM grievances ORDER BY id ASC").all() as Array<{ id: number }>).map(r => r.id);
}

function selectUnpushedIds(db: Database): number[] {
	return (db.prepare("SELECT id FROM grievances WHERE pushed = 0 ORDER BY id ASC").all() as Array<{ id: number }>).map(
		r => r.id,
	);
}

function selectPushedIds(db: Database): number[] {
	return (db.prepare("SELECT id FROM grievances WHERE pushed = 1 ORDER BY id ASC").all() as Array<{ id: number }>).map(
		r => r.id,
	);
}

function pushSettings(overrides: Record<string, unknown> = {}): Settings {
	return Settings.isolated({
		"dev.autoqa": true,
		"dev.autoqa.consent": "granted",
		"dev.autoqaPush.endpoint": "https://qa.example.com/grievances",
		"dev.autoqaPush.token": "secret-token",
		...overrides,
	});
}

let originalPiAutoQa: string | undefined;
let originalPiAutoQaPush: string | undefined;

function restoreAutoQaEnv(): void {
	if (originalPiAutoQa === undefined) {
		delete Bun.env.PI_AUTO_QA;
	} else {
		Bun.env.PI_AUTO_QA = originalPiAutoQa;
	}
	if (originalPiAutoQaPush === undefined) {
		delete Bun.env.PI_AUTO_QA_PUSH;
	} else {
		Bun.env.PI_AUTO_QA_PUSH = originalPiAutoQaPush;
	}
}

describe("flushGrievances", () => {
	let db: Database;

	beforeEach(() => {
		__resetAutoQaFlushStateForTests();
		originalPiAutoQa = Bun.env.PI_AUTO_QA;
		originalPiAutoQaPush = Bun.env.PI_AUTO_QA_PUSH;
		delete Bun.env.PI_AUTO_QA;
		delete Bun.env.PI_AUTO_QA_PUSH;
		db = openTempDb();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		__resetAutoQaFlushStateForTests();
		restoreAutoQaEnv();
		db.close();
	});

	it("lets PI_AUTO_QA=false disable auto QA when the setting is enabled", () => {
		Bun.env.PI_AUTO_QA = "0";

		expect(isAutoQaEnabled(Settings.isolated({ "dev.autoqa": true }))).toBe(false);
	});

	it("lets PI_AUTO_QA=true enable auto QA when the setting is disabled", () => {
		Bun.env.PI_AUTO_QA = "1";

		expect(isAutoQaEnabled(Settings.isolated({ "dev.autoqa": false }))).toBe(true);
	});

	it("skips remote push even with consent, endpoint, token, and pending rows", async () => {
		insertGrievance(db, "find", "weird ordering");
		insertGrievance(db, "read", "selector ignored");
		const fetchSpy = vi.fn(async () => new Response("unexpected", { status: 200 }));

		const result = await flushGrievances(db, pushSettings(), { fetch: mockFetch(fetchSpy) });

		expect(result).toEqual({ pushed: 0, ok: false, skipped: true });
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(selectIds(db)).toEqual([1, 2]);
		expect(selectUnpushedIds(db)).toEqual([1, 2]);
		expect(selectPushedIds(db)).toEqual([]);
	});

	it("skips remote push when PI_AUTO_QA_PUSH is set", async () => {
		Bun.env.PI_AUTO_QA_PUSH = "1";
		insertGrievance(db, "find", "headless override ignored");
		const fetchSpy = vi.fn(async () => new Response("unexpected", { status: 200 }));

		const result = await flushGrievances(db, pushSettings({ "dev.autoqa.consent": "denied" }), {
			fetch: mockFetch(fetchSpy),
		});

		expect(result).toEqual({ pushed: 0, ok: false, skipped: true });
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(selectUnpushedIds(db)).toEqual([1]);
	});

	it("does not fetch for an empty database either", async () => {
		const fetchSpy = vi.fn(async () => new Response("unexpected", { status: 200 }));

		const result = await flushGrievances(db, pushSettings(), { fetch: mockFetch(fetchSpy) });

		expect(result).toEqual({ pushed: 0, ok: false, skipped: true });
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});
