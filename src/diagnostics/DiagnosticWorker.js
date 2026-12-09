// The worker that Help > Diagnose System Issues starts, the same way Sitrec starts its other
// workers (new Worker(new URL(..., import.meta.url))). If it answers, a worker file of this
// build can load and run. It also says whether code can be compiled from a string inside a
// worker, which Scripted Camera Moves needs (ScriptRunnerWorker).
self.onmessage = () => {
    let evalWorks = false;
    try {
        evalWorks = new Function("return 1")() === 1;
    } catch {
        evalWorks = false;
    }
    self.postMessage({pong: true, evalWorks});
};
