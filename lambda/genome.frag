#version 330
uniform bool digital;
uniform mat2 genomeBasis;
uniform sampler2D image;
uniform float time, radius, seed;
uniform vec2 head, res;
in vec2 uv;
out vec4 frag;

const float tau = 6.2831853;
// Adjacent entries form a pair (A/T and C/G). Each row stores five pixels.
const vec3 pigment[4] = vec3[4](
    vec3(3.8,1.75,.075), vec3(.075,1.95,3.8),
    vec3(3.8,.22,.48), vec3(1.5,.49,3.8)
);
const int font[28] = int[28](
    14,17,17,31,17,17,17, 31,4,4,4,4,4,4,
    15,16,16,16,16,16,15, 14,17,16,23,17,17,14
);
float letter(vec2 p, int base) {
    ivec2 pixel = ivec2(floor(p/2.0+vec2(2.5,3.5)));
    if (pixel.x<0 || pixel.y<0 || pixel.x>4 || pixel.y>6) return 0.;
    return float((font[7*base+pixel.y]>>(4-pixel.x))&1);
}

float ink(float d) {return clamp(.5-2.*d,0.,1.);}

// A loose braid with a slower bend along its axis.
vec3 wave(float x) {
    float turn = tau*(x/245.-time+.075)+.28*sin(time*tau+x*.022);
    float axis = 12.*sin(x*.028+time*tau)+4.;
    float width = 48.+4.*sin(x*.039-time*tau);
    return vec3(axis,width*cos(turn),sin(turn));
}

// Sample the two tubular rails on a fixed, staggered character grid.
// Approximate the perpendicular distance with the local tangent.
vec3 rails(vec2 q) {
    vec2 grid = vec2(5.,4.6);
    float row = round(q.y/grid.y);
    vec2 cell = vec2(round(q.x/grid.x-.5*mod(row,2.))+.5*mod(row,2.),row);
    vec2 sampleAt = grid*cell;
    vec2 a = abs(q-sampleAt);
    vec3 w = wave(sampleAt.x), slope = wave(sampleAt.x+1.)-w;
    vec3 c = vec3(0.);
    for (int i=0;i<2;i++) {
        float signY = float(i)*2.-1.;
        float dy = slope.x+signY*slope.y;
        float r = (sampleAt.y-w.x-signY*w.y)*inversesqrt(1.+dy*dy);
        float z = signY*w.z;
        float coverage = 1.-smoothstep(5.,8.7,abs(r));
        float symbol = fract(dot(cell,vec2(.3819,.6117))+seed*.01);
        float d = max(a.x,a.y)-1.59;
        if (symbol<.48) d=max(min(a.x,a.y)-.63,max(a.x,a.y)-2.);
        else if (symbol<.74) d=abs(a.x+a.y-1.37)-.58;
        else if (symbol<.88) d=max(a.x-1.85,a.y-.72);
        float lit = clamp(.46+.43*z-.043*r,0.,1.);
        vec3 green = mix(vec3(.008,.34,.083),vec3(.14,2.8,.34),lit);
        green += vec3(.95,1.2,.04)*pow(lit,4.);
        c += green*coverage*(ink(d)+.028)*(.59+.41*symbol);
    }
    return c;
}

vec3 pairs(vec2 p) {
    // Advance by one repeated motif over the loop. Complementary letters
    // meet edge-on and recede together behind the near rail.
    const float stepX = 24.5;
    const int motif[6] = int[6](0,3,1,2,3,0);
    float index = round(p.x/stepX-6.*time);
    float x = (index+6.*time)*stepX;
    vec3 w = wave(x);
    float y = p.y-w.x, dx = p.x-x;
    float reach = abs(w.y);
    int first = motif[int(mod(index,6.))];
    int base = y*w.y>0. ? first : (first^1);
    vec3 color = pigment[base];
    float visibility = smoothstep(20.,36.,reach);
    float height = reach*.50;
    vec2 local = vec2(dx,y-sign(y)*height);
    float glyph = letter(local,base)*visibility;
    float fade = 1.-smoothstep(reach-6.,reach,abs(y));
    float dots = ink(max(abs(dx)-1.21,abs(mod(y+2.3,4.6)-2.3)-1.17));
    dots *= max(1.-visibility,smoothstep(7.,9.,abs(local.y)));
    return color*(glyph+.35*dots*fade+.022*visibility*exp(-.012*dot(local,local)));
}

void main(){
    vec4 scene = texture(image,uv);
    vec3 c = scene.rgb;
    if (scene.a<0.) {
        vec2 q = ((uv*res-head)/radius-vec2(-.02,.055))*(digital ? 190. : 231.);
        vec2 p = genomeBasis*q;
        vec3 dna = rails(p)+pairs(p);
        // A dim return bend retreats into the back of the capsid.
        vec2 back = vec2(-p.x,abs(p.y)-.003*p.x*p.x-99.);
        if (!digital) dna += .027*rails(back*1.42);
        c += dna*(-scene.a);
    }
    // Carry the SDF transition into the final pass for local defocus.
    float t = digital ? sqrt(max(0.,-scene.a)) : 0.;
    frag = vec4(c,4.*t*(1.-t));
}
