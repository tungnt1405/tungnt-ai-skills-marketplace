/**
 * Registry of security scanner groups and their check manifests.
 * @module groups
 */

import * as owasp from './owasp/scan.mjs';
import * as ai from './ai/scan.mjs';
import * as password from './password/scan.mjs';
import * as credentials from './credentials/scan.mjs';
import * as devsecops from './devsecops/scan.mjs';
import { GROUP as probesGroupMeta, probe } from './probes/http.mjs';

const probesGroup = {
  GROUP: probesGroupMeta,
  /**
   * Execute the active HTTP probes group against options.url.
   * @param {{ options: { url: string | null, ownTarget: boolean }, checks: string[] }} spec
   */
  run: (spec) => probe({
    url: spec.options.url,
    checks: spec.checks,
    allowNonLoopback: spec.options.ownTarget,
  }),
};

/** Ordered registry of scanner groups exposed to the CLI orchestrator. */
export const GROUPS = Object.freeze([owasp, ai, password, credentials, devsecops, probesGroup]);

/** Map from group name to the list of checks supported by that group. */
export const CHECKS_BY_GROUP = Object.freeze(
  Object.fromEntries(GROUPS.map((entry) => [entry.GROUP.name, entry.GROUP.checks])),
);
