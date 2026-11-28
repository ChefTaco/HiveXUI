// Proser readiness contract: the anonymous `GET /api/readiness` answer that Proser's web shell
// passes through from its Factory. Written from Proser's public readiness view (see
// proser-readiness.provenance.json); it imports only zod, never the service.
//
// Objects are not strict: a component Proser adds later is kept as a string state, and a field
// this contract does not name is dropped. Proser answers 200 when ready and 503 when not, with
// the same body.
import { z } from 'zod';

export const proserReadinessContractVersion = 1;

/** Each component reports `ready`, `healthy`, `disabled` or `unavailable`. */
export const proserComponentStateSchema = z.string().regex(/^[a-z][a-z-]{0,31}$/);

/** GET /api/readiness */
export const proserReadinessSchema = z.object({
  success: z.boolean(),
  data: z.object({
    ready: z.boolean(),
    components: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/), proserComponentStateSchema),
  }),
});
export type ProserReadiness = z.infer<typeof proserReadinessSchema>;
