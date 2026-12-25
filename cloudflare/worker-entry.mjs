// zfb build writes this module before `cf build` bundles the Worker entrypoint.
import generatedWorkerModule from "../dist/_worker.js";

import { createRouteAwareWorker } from "./route-aware-dispatch.mjs";

export default createRouteAwareWorker(generatedWorkerModule);
