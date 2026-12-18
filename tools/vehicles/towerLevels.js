// The roof handle sets overall height. With a specified office pitch, fit
// the entrance below the first service pair using the remaining height.
// Keep legacy uniform spacing if there is no room for the requested layout.
export function towerLevels(p) {
    const {height, storeys, firstBand, bandInterval} = p;
    const service = new Set();
    for (let i = firstBand; i <= storeys; i += bandInterval) {
        // Leave the last story visible where the upper band meets the crown.
        const start = Math.max(1, Math.min(i,storeys-2));
        service.add(start);
        service.add(start + 1);
    }
    const base = firstBand - 1;
    const office = p.typicalStoreyHeight;
    const mechanical = p.servicePairHeight / 2 || office;
    const entrance = height - (storeys - base - service.size)*office - service.size*mechanical;
    const fit = office > 0 && base > 0 &&
        firstBand <= storeys-2 && entrance > 0 && entrance <= height*.24;
    const pitch = fit ? office : height/storeys;
    const lobby = fit ? entrance : Math.min(base*pitch, height*.24);
    const levels = Array.from({length:storeys+1}, (_,i) => i*pitch);
    if (fit) {
        for (let i=1; i<base; i++) levels[i] = lobby*i/base;
        levels[base] = lobby;
        for (let i=base+1; i<storeys; i++)
            levels[i] = levels[i-1] + (service.has(i) ? mechanical : pitch);
        levels[storeys] = height;
    }
    return {levels, service, lobby, pitch};
}
