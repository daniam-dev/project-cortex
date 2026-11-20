import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

function launcher(override) {
  if (override) return [path.resolve(override)];
  if (process.platform !== 'win32') return ['codex'];
  for (const part of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const directory = path.resolve(part);
    const candidate = path.join(directory, 'codex.exe');
    if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) return [candidate];
    // npm puts a shell shim on Windows. Invoke its JavaScript entry directly.
    const npmEntry = path.join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (fs.existsSync(path.join(directory, 'codex.cmd')) && fs.existsSync(npmEntry)) return [process.execPath, npmEntry];
  }
  return null;
}

export function codexVersion(override) {
  const launch = launcher(override);
  if (!launch) return null;
  const [command, ...args] = launch;
  const result = spawnSync(command, [...args, '--version'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
  return result.status === 0 ? result.stdout.trim() || null : null;
}

export function listHooks(root, launch) {
  if (!launch) return Promise.resolve({ reason: 'Ejecutable de Codex no disponible' });
  const [command, ...args] = launch;
  return new Promise(resolve => {
    const child = spawn(command, [...args, 'app-server', '--listen', 'stdio://'], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const timer = setTimeout(() => finish(inventory ?? { reason: 'App Server no respondió dentro del plazo' }), 5000);
    let buffer = '', received = 0, initialized = false, done = false;
    let inventory, configRead = false, featureEnabled = null;
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.stdin.end();
      // Closing stdin lets the App Server exit. A timeout also releases the client pipes.
      child.stdout.destroy();
      child.kill();
      resolve({ ...result, featureEnabled });
    }
    function send(message) { child.stdin.write(JSON.stringify(message) + '\n'); }
    child.once('error', () => finish({ reason: 'Ejecutable de Codex no disponible' }));
    child.stdin.on('error', () => finish({ reason: 'No se pudo comunicar con App Server' }));
    child.once('close', () => finish(inventory ?? { reason: 'App Server terminó sin devolver hooks/list' }));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (done) return;
      received += Buffer.byteLength(chunk);
      if (received > 2_000_000) return finish({ reason: 'Respuesta de App Server demasiado grande' });
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        let response;
        try { response = JSON.parse(line); } catch { continue; }
        if (response?.id === 1 && !initialized) {
          if (!response.result) return finish({ reason: 'App Server no aceptó initialize' });
          initialized = true;
          send({ method: 'initialized' });
          send({ id: 2, method: 'hooks/list', params: { cwds: [root] } });
          send({ id: 3, method: 'config/read', params: { cwd: root, includeLayers: false } });
        } else if (response?.id === 2 && initialized) {
          const reason = response.error?.code === -32601 ? 'Esta versión de App Server no admite hooks/list' : 'App Server no devolvió un inventario de hooks';
          if (!response.result) return finish({ reason });
          inventory = { result: response.result };
          if (configRead) return finish(inventory);
        } else if (response?.id === 3 && initialized) {
          const flag = response.result?.config?.features?.hooks;
          if (typeof flag === 'boolean') featureEnabled = flag;
          configRead = true;
          if (inventory) return finish(inventory);
        }
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'project-cortex-doctor', version: '1.1.0' }, capabilities: { experimentalApi: true } } });
  });
}

function samePath(left, right) {
  if (typeof left !== 'string' || !path.isAbsolute(left)) return false;
  const normalize = p => process.platform === 'win32' ? path.normalize(p).toLowerCase() : path.normalize(p);
  return normalize(left) === normalize(right);
}

export async function diagnose(cortex, events, override, probeHooks = listHooks) {
  let manifest, installationError, partial;
  try {
    manifest = cortex.manifest(false, true);
    partial = !manifest && (cortex.read('.codex/cortex/cortex.mjs') !== null || cortex.transactions().some(tx => tx.data.status === 'pending'));
  }
  catch (error) { installationError = error.message; }
  const check = cortex.check();
  const installation = { status: installationError ? 'invalid' : partial ? 'needs-attention' : !manifest ? 'absent' : check.errors.length ? 'needs-attention' : 'present',
    version: manifest?.version ?? null, schema: manifest?.schema ?? null, errors: check.errors, warnings: check.warnings };
  let observed;
  try {
    const state = cortex.state();
    const hookInput = events.filter(event => state.hookObserved?.[event] === true);
    const legacy = events.filter(event => state.observed[event] === true && !hookInput.includes(event));
    observed = { status: hookInput.length || legacy.length ? 'observed' : 'none', hookInput, legacy,
      manualBegin: state.manualBeginObserved === true, turnCount: Object.keys(state.turns).length,
      reason: hookInput.length || legacy.length ? 'Los registros locales aceptan eventos simulados y no autentican su origen.' : 'No hay eventos de hook registrados localmente.' };
  } catch (error) { observed = { status: 'unknown', reason: error.message }; }

  const version = codexVersion(override);
  const probe = await probeHooks(cortex.root, launcher(override));
  const row = Array.isArray(probe.result?.data) && probe.result.data.find(data => samePath(data?.cwd, cortex.root));
  const featureEnabled = probe.featureEnabled ?? null;
  const detection = { source: 'Codex App Server hooks/list', scope: 'cwd', version, featureEnabled };
  const disabledReason = 'Codex config/read informa que hooks está deshabilitado para el directorio.';
  const effectiveTrust = featureEnabled === false ? { status: 'blocked', reason: disabledReason } :
    { status: 'unknown', reason: 'Sin evidencia para este checkout; revisar /hooks en la sesión de interés.' };
  if (!Array.isArray(row?.hooks) || !Array.isArray(row.errors) || !Array.isArray(row.warnings)) {
    return { installation, detection: { ...detection, status: 'unknown', reason: probe.reason ?? 'Sin inventario válido para este checkout' }, effectiveTrust, observed };
  }

  const hookPath = path.join(cortex.root, '.codex', 'hooks.json');
  const handlers = events.map(event => {
    const expected = cortex.hookDefinition(event).hooks[0];
    const expectedEvent = event[0].toLowerCase() + event.slice(1);
    const matching = row.hooks.filter(hook => hook?.eventName === expectedEvent && hook.source === 'project' &&
      samePath(hook.sourcePath, hookPath) && hook.handlerType === 'command' && hook.command === expected.command &&
      hook.timeoutSec === expected.timeout && hook.matcher == null && hook.async !== true);
    if (matching.length !== 1) return { event, detected: matching.length > 0, matches: matching.length, effective: featureEnabled === false ? 'blocked' : 'unknown' };
    const { enabled, trustStatus } = matching[0];
    let effective = 'unknown';
    if (featureEnabled === false || enabled === false || ['modified', 'untrusted'].includes(trustStatus)) effective = 'blocked';
    else if (enabled === true && ['trusted', 'managed'].includes(trustStatus)) effective = 'allowed';
    return { event, detected: true, matches: 1, enabled: enabled ?? null, trustStatus: trustStatus ?? null, effective };
  });
  const found = handlers.filter(handler => handler.matches === 1).length;
  const status = row.errors.length || handlers.some(handler => handler.matches > 1) ? 'incomplete'
    : found === events.length ? 'detected' : found ? 'partial' : 'not-detected';
  const outcomes = new Set(handlers.map(handler => handler.effective));
  if (status !== 'incomplete') effectiveTrust.status = outcomes.size === 1 ? [...outcomes][0] : 'mixed';
  if (featureEnabled === false) {
    effectiveTrust.status = 'blocked';
    effectiveTrust.reason = disabledReason;
  } else if (status === 'incomplete') effectiveTrust.reason = 'Codex devolvió errores o múltiples definiciones idénticas; el inventario es parcial.';
  else if (!found) effectiveTrust.reason = 'El inventario no contiene las definiciones esperadas; no hay evidencia de su confianza.';
  else effectiveTrust.reason = 'Estado devuelto por Codex para esta consulta por directorio. Consulta /hooks para el estado de un hilo activo.';
  return { installation, detection: { ...detection, status, handlers, warnings: row.warnings.length, errors: row.errors.length }, effectiveTrust, observed };
}
