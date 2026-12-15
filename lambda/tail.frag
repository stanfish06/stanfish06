#version 330
uniform bool digital;
uniform vec3 tint;
uniform float tip,travel;
uniform vec3 axis;
in vec3 n,p;
in vec2 data;
out vec4 frag;
void main(){
    vec3 N = normalize(n);
    float k = max(0., dot(N,normalize(vec3(-.54,-.65,.51))));
    float glint = max(0.,dot(N,normalize(vec3(-.42,-.45,.8))));
    float edge = pow(1.-clamp(N.z,0.,1.),3.);
    if (digital) {
        float ring = smoothstep(.942,.997,data.x);
        float shade = .003 + .008*k + .19*edge + ring*(.085+.083*k);
        if (dot(p,axis)>tip-travel+20.) shade = .074+.065*k+.033*edge;
        shade += .2*data.y;
        frag = vec4(tint*shade*clamp(1.1+p.z*.00082,.48,1.),0.);
        return;
    }
    vec3 c = vec3(.017,.026,.077)+vec3(.28,.55,.63)*k*k;
    c += vec3(.69,.99,1.)*pow(glint,16.) + vec3(.14,.15,.36)*edge;
    c += vec3(.20,.096,.37)*max(0.,N.x)*max(0.,N.x);
    c *= (.29+.94*data.x)*smoothstep(155.,270.,length(p.xy));
    c += vec3(.067,1.2,.59)*data.y;
    c *= clamp(1.1+p.z*.0012,.41,1.);
    frag = vec4(c,0.);
}
