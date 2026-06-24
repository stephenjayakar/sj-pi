/** Telemetry export compatibility shim.
 *
 * This build intentionally does not register an OpenTelemetry provider or send
 * spans to OTLP endpoints, even when OTEL_* environment variables are present.
 */

/**
 * Whether {@link initTelemetryExport} registered a real provider.
 */
export function isTelemetryExportEnabled(): boolean {
	return false;
}

/**
 * Intentionally no-op. Kept so existing CLI startup code and public imports do
 * not need conditional wiring.
 */
export async function initTelemetryExport(): Promise<void> {
	return;
}

/**
 * Flush any buffered spans to the exporter. No-op when export is disabled.
 * Hosts embedding the agent can call this at natural boundaries (e.g. the end
 * of a turn) so traces surface promptly rather than on the batch interval.
 */
export async function flushTelemetryExport(): Promise<void> {
	return;
}
