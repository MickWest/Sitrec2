/** @jest-environment jsdom */
import {openAnalysisInspector} from "../src/AnalysisInspector";
import {AnalysisJobs} from "../src/AgentAnalysisJobs";
import {Globals} from "../src/Globals";
jest.mock("../src/Globals", () => {
    const videoData = {};
    return {Sit:{frames:250,fps:25}, Globals:{loadGeneration:1},NodeMan:{get:()=>({videoData})}};
});
jest.mock("../src/par", () => ({par:{frame:5}}));
jest.mock("../src/starTrack/StarTrackerUI", () => ({solveStarFrame:async () => ({solved:true})}));

test("searching selects a tool without running it and its table can be read as text", async () => {
    HTMLDialogElement.prototype.showModal = function() { this.open = true; };
    const handleAPICall = jest.fn(async ({fn}) => ({success:true,result:fn === "listTracks"
        ? {tracks:[{id:"A"}]} : {valid:1,rows:[{frame:0,rangeM:42}]}}));
    openAnalysisInspector({handleAPICall});
    const search = document.querySelector('input[type=search]');
    search.value = "match horizon";
    search.dispatchEvent(new Event("input"));
    expect(document.querySelector("select").value).toBe("matchSkylineStatus");
    expect(document.querySelector("form a").href).toContain("/docs/MatchSkylineAPI.");
    expect(handleAPICall).not.toHaveBeenCalled();
    search.value = "closest approach";
    search.dispatchEvent(new Event("input"));
    expect(document.querySelector("select").value).toBe("sampleTrack");
    expect(handleAPICall).toHaveBeenCalledTimes(1);
    document.querySelector("input[name=id]").value = "A";
    document.querySelector("form").dispatchEvent(new Event("submit"));
    await Promise.resolve();
    expect(handleAPICall).toHaveBeenLastCalledWith({fn:"sampleTrack",args:{id:"A",startFrame:0,endFrame:249,stride:3}},"ui");
    expect(document.querySelector("td:last-child").textContent).toBe("42");
});
test("job identity, source, cancellation and scene replacement", async () => {
    const jobs = new AnalysisJobs();
    const {jobId} = jobs.start("stars","chat");
    expect(() => jobs.status(jobId,"mcp")).toThrow();
    expect(() => jobs.start("stars","chat")).toThrow();
    jobs.status(jobId,"chat",true);
    await new Promise(resolve => setTimeout(resolve,0));
    expect(jobs.status(jobId,"chat").status).toBe("cancelled");
    const second = jobs.start("stars","chat");
    await new Promise(resolve => setTimeout(resolve,0));
    expect(jobs.status(second.jobId,"chat").result.solved).toBe(true);
    Globals.loadGeneration++;
    expect(() => jobs.status(second.jobId,"chat")).toThrow();
});
