// Rectangles use a bottom-left origin, in native detector pixels unless specified.
export function regionInsideTiles(bounds, tiles, width,height, tile=4) {
    const cols=Math.ceil(width/tile), available=new Set(tiles.map(([x,y])=>y/tile*cols+x/tile));
    return bounds.every(b=>{
        if (!b) return false;
        if (!b.length) return true;
        const x0=Math.max(0,Math.floor(b[0]/tile)),y0=Math.max(0,Math.floor(b[1]/tile));
        const x1=Math.min(cols,Math.ceil(b[2]/tile)),y1=Math.min(Math.ceil(height/tile),Math.ceil(b[3]/tile));
        for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(!available.has(y*cols+x))return false;
        return true;
    });
}

export function compactPhaseViewports([x,y,w,h],W,H,s) {
    // Each 8-tap half-native interpolation reaches at most 2.5 native pixels. Use 3 pixels on all sides.
    const l=Math.max(0,x-3),r=Math.min(W,x+w+3),b=Math.max(0,y-3),t=Math.min(H,y+h+3);
    return {rows:[2*l,y*s,2*(r-l),h*s],phases:[l,b,r-l,t-b]};
}

export function downsampleView([x,y,w,h],divisor) {
    const left=Math.floor(x/divisor),bottom=Math.floor(y/divisor);
    return [left,bottom, Math.ceil((x+w)/divisor)-left,Math.ceil((y+h)/divisor)-bottom];
}

export const compactRadianceDiagnostic=`
    uniform sampler2D tRadiance,tSky;
    uniform ivec4 rect;
    out vec4 result;
    void main() {
        ivec2 p=ivec2(gl_FragCoord.xy);
        bool inside=all(greaterThanEqual(p,rect.xy)) && all(lessThan(p,rect.xy+rect.zw));
        float radiance=inside ? texelFetch(tRadiance,p,0).r : texelFetch(tSky,p,0).r;
        result=vec4(radiance,0.0,0.0,1.0);
    }`;

// Enclose a rectangle in integer grid cells after expanding/shifting it, clipped to the actual output.
// The spatial-pyramid reduction reads indices 2*p+[-1,2]. Padding one source pixel either side of the
// input support before floor/ceil division therefore encloses every nonzero output cell, at edges too.
export function padView([x,y,w,h],radius,W,H,shift=0) {
    const left=Math.max(0,x-radius+shift), bottom=Math.max(0,y-radius+shift);
    return [left,bottom,Math.min(W,x+w+radius+shift)-left,Math.min(H,y+h+radius+shift)-bottom];
}
