#version 330
uniform vec2 res, head, foot[3];
uniform vec3 axis, plane[20];
uniform float radius, elongation, focal, tip, travel;
uniform vec2 spoke[5];
uniform sampler2D depthMap;
in vec2 uv;
out float radiance;

float segment(vec3 p, vec3 a, vec3 b) {
    vec3 ab = b-a;
    return length(p-a-ab*clamp(dot(p-a,ab)/dot(ab,ab),0.,1.));
}

// Use the shell's supporting planes as a conservative step bound.
// The halo only needs the envelope of the fine shaft corrugations.
vec3 distances(vec3 p, mat3 basis) {
    vec3 local = p*basis;
    vec3 q = p+axis*local.z*(1./elongation-1.);
    float shell = length(q)-radius;
    if (shell<140.) {
        for (int j=0;j<20;j++)
            shell=max(shell,dot(q,plane[j])-.794654*radius);
    }
    float hub = tip-travel;
    float shaft = segment(local,vec3(0.),vec3(0.,0.,hub+28.))-16.;
    local.z -= hub;
    float feet = length(local-vec3(0.,0.,75.))-145.;
    if (feet<85.) {
        // Both links of a foot lie in one radial plane. The nearest spoke
        // also has the smallest distance to either of its segments.
        vec2 radial = spoke[0];
        for (int j=1;j<5;j++)
            if (dot(local.xy,spoke[j])>dot(local.xy,radial)) radial=spoke[j];
        vec3 a = vec3(radial*foot[0].x,foot[0].y);
        vec3 b = vec3(radial*foot[1].x,foot[1].y);
        vec3 c = vec3(radial*foot[2].x,foot[2].y);
        feet = min(segment(local,a,b),segment(local,b,c))-2.;
        feet = min(feet,segment(local,vec3(0.,0.,24.),vec3(0.,0.,98.))-4.);
    }
    return vec3(shell,shaft,feet);
}

void main() {
    vec3 right = normalize(vec3(axis.y,-axis.x,0.));
    mat3 basis = mat3(right,cross(right,axis),axis);
    vec2 xy = uv*res-head;
    vec3 ray = vec3(xy/focal,-1.);
    float speed=length(ray);
    // Match the depth encoding used by the shell and the tail.
    float stopZ=max(-780.,(.5-texture(depthMap,uv).r)*2048.);
    float z=425., transmittance=1.;
    radiance=0.;
    for (int i=0;i<88;i++) {
        if (z<=stopZ) break;
        vec3 p = vec3(xy,0.)-ray*z;
        vec3 d = max(distances(p,basis),0.);
        float nearest=min(d.x,min(d.y,d.z));
        float ds=min(clamp(.58*nearest+2.8,2.8,90.),(z-stopZ)*speed);
        // Soft inverse-square falloff with a finite core for each emitter.
        vec3 u=d/vec3(27.,19.,10.);
        vec3 energy=exp(-u*.65)/(1.+u*u);
        float scatter=dot(energy,vec3(.00014,.00029,.00049));
        float extinction=.00065*dot(energy,vec3(1.));
        float halfStep=exp(-.5*extinction*ds);
        radiance+=transmittance*halfStep*scatter*ds;
        transmittance*=halfStep*halfStep;
        z-=ds/speed;
    }
}
