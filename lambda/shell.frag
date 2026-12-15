#version 330
uniform bool digital;
uniform mat2 genomeBasis;
uniform vec3 tint;
uniform vec2 head,res;
uniform float radius,seed,elongation,focal;
uniform vec3 axis;
uniform vec3 plane[20],corner[20],edge[20];
in vec2 uv;
out vec4 frag;

float hash(vec2 p) {
    vec3 v = fract(p.xyx*vec3(.1031,.11369,.13787)+seed*.01);
    v += dot(v,v.yzx+19.19);
    return fract((v.x+v.y)*v.z);
}

vec3 space(vec2 xy) {
    if (digital) return vec3(0.);
    vec2 q = (xy-head)/radius;
    vec3 c = vec3(.00065,.001,.003);
    c += vec3(.002,.014,.018)*exp(-1.65*dot(q,q));
    vec2 w = (xy-res*vec2(.42,.73))/vec2(185,290);
    c += vec3(.0016,.003,.009)*exp(-dot(w,w));
    // Out-of-focus motes in three depth planes.
    for (int i=0;i<3;i++) {
        vec2 pos = xy/(24.+float(i)*29.);
        vec2 id = floor(pos);
        vec2 f = fract(pos)-.2-.6*vec2(hash(id),hash(id+71.));
        float d = length(f)*(33.-float(i)*10.);
        c += vec3(.22,.56,.64)*pow(hash(id+93.),7.)*exp(-d*d)*(.47/(1.+float(i)*6.));
    }
    return c;
}

// Transform perspective rays into the local space of the regular icosahedron.
vec3 unscale(vec3 v){
    return v+axis*dot(axis,v)*(1./elongation-1.);
}

// Reflect a broad studio panel and a thinner strip in the beveled faces.
float silver(vec3 N, vec3 view, vec2 st) {
    vec3 r = reflect(-view,N);
    float band = dot(r,normalize(vec3(-.48,-.82,.31)));
    float strip = dot(r,normalize(vec3(.86,.24,-.52)));
    float broad = exp(-52.*(band-.65)*(band-.65));
    float narrow = exp(-580.*(strip-.44)*(strip-.44));
    float grazing = pow(1.-clamp(dot(N,view),0.,1.),4.);
    // The grain follows each plate's tangent, fixed to the surface.
    float grain = hash(floor(st*radius*vec2(.055,1.17)))-.5;
    float shine = .008+.17*broad+.24*narrow+.058*grazing;
    shine += .19*pow(broad,13.);
    return shine*(1.+.26*grain);
}

void main(){
    vec2 xy = uv*res;
    vec2 ray = (xy-head)/radius;
    gl_FragDepth = .99;
    frag = vec4(space(xy),0.);
    if (length(ray)>elongation*1.15) return;
    vec3 origin = unscale(vec3(ray,0.));
    vec3 rayDir = unscale(vec3(-ray*radius/focal,1.));
    float nearZ = 10., farZ = -10.;
    int face=0;
    for (int i=0;i<20;i++) {
        vec3 n = plane[i];
        float denom = dot(rayDir,n);
        float distance = .794654-dot(origin,n);
        if (abs(denom)<.00001) {
            if (distance<0.) return;
            continue;
        }
        float z = distance/denom;
        if (denom<0.) farZ = max(farZ,z);
        else if (z<nearZ) { nearZ=z; face=i; }
    }
    if (farZ>nearZ) return;
    gl_FragDepth = .5 - nearZ * radius / 2048.;
    vec3 p = origin + nearZ*rayDir;
    vec3 normal = plane[face], a = edge[face], b = cross(normal,a);
    vec2 st = vec2(dot(a,p-corner[face]),dot(b,p-corner[face]));
    float border = 1.;
    vec3 bevel = vec3(0.);
    for (int i=0;i<20;i++) {
        if (i==face) continue;
        float h = max(0.,.794654-dot(plane[i],p));
        border = min(h,border);
        bevel += plane[i]*exp(-h*85.);
    }
    vec3 N = normalize(unscale(normal+.26*p+bevel));
    vec3 light = normalize(vec3(-.54,-.78,.49));
    vec3 key = normalize(vec3(-.48,-.65,.87));
    float seam = exp(-border*180.);
    // The oval window crosses several plates. Keep their faint reflections.
    vec2 lens = mat2(.985,-.172,.172,.985)*(ray-vec2(-.02,.055));
    float cut = .608-length(lens*vec2(1.,.858));
    if (digital) {
        // A fixed pixel pitch keeps the stipple legible on foreshortened faces.
        vec2 cell = abs(mod(xy,5.)-2.5);
        float dotMask = 1.-smoothstep(.54,1.06,length(cell));
        vec3 view = normalize(vec3(-ray*radius/focal,1.));
        float metal = silver(N,view,st);
        // Signed distance to a capsule aligned with the helix. The two
        // materials crossfade over a broad band without drawing a rim.
        vec2 q = genomeBasis*(ray-vec2(-.02,.055));
        q.x -= clamp(q.x,-.48,.48);
        float sdf = length(q)-.50;
        float transmission = 1.-smoothstep(-.23,.17,sdf);
        transmission *= smoothstep(.02,.38,nearZ-farZ);
        vec3 ink = tint*metal;
        float edges = exp(-border*240.);
        float outer = exp(-max(0.,nearZ-farZ)*61.);
        ink += tint*((.025+.23*metal)*dotMask + (.10+1.25*metal)*edges + .32*outer);
        vec3 interior = vec3(.00065);
        frag = vec4(mix(ink,interior,transmission),-transmission*transmission);
        return;
    }
    float rim = exp(-abs(cut)*140.);
    vec3 mint = vec3(.25,1.,.61);
    if (cut>0.) {
        vec3 glass = vec3(.001,.004,.009);
        glass += vec3(.004,.028,.031)*exp(-cut*11.);
        glass += vec3(.007,.014,.022)*seam;
        glass += vec3(.004,.011,.015)*pow(max(0.,dot(N,key)),10.);
        // A second, inset edge gives the cut shell visible thickness.
        float inside = exp(-abs(cut-.039)*145.);
        glass *= .32+.68*smoothstep(.035,.055,cut);
        glass += mint*(.56*rim+.12*inside);
        glass += vec3(.013,.104,.047)*exp(-cut*14.)*max(.0,-N.y);
        frag = vec4(glass,-smoothstep(.01,.11,cut));
        return;
    }

    // Nearest site on the triangular lattice of each plate.
    vec2 t = st*6./1.051462;
    vec2 pitch = vec2(1.,1.73205);
    vec2 f = t-pitch*round(t/pitch);
    vec2 g = t-pitch*(round(t/pitch-.5)+.5);
    if (dot(g,g)<dot(f,f)) f=g;
    float r = length(f);
    float h = max(abs(f.x),dot(abs(f),vec2(.5,.866025)));
    float angle = atan(f.y,f.x);
    float petal = .5+.5*cos(6.*angle-3.*r);
    vec2 local = f/max(r,.001);
    vec3 dir = a*local.x+b*local.y;
    float slope = .16*sin(10.*r-1.)+.45*smoothstep(.41,.49,h)-.45*exp(-abs(r-.14)*30.);
    N = normalize(N+dir*slope);
    float diffuse = max(0.,dot(N,light));
    float spec = max(0.,dot(N,key));
    float fresnel = pow(1.-clamp(N.z,0.,1.),3.);
    vec3 c = vec3(.016,.024,.071)+vec3(.27,.50,.55)*diffuse*diffuse;
    c += vec3(.5,.81,.93)*pow(spec,18.);
    c += vec3(.14,.065,.27)*max(N.y,0.);
    c += vec3(.13,.28,.41)*fresnel;
    c *= (.73+.27*petal)*(.37+.63*smoothstep(.07,.19,r));
    c *= 1.-.53*smoothstep(.45,.50,h);
    c *= 1.-.68*seam;
    c += vec3(.38,.75,.74)*exp(-abs(h-.448)*130.)*(.13+diffuse);
    c += mint*.36*exp(-r*r*570.);
    c += mint*(.075*exp(cut*17.)+rim);
    c += vec3(.33,.55,.76)*exp(-abs(border-.009)*370.);
    c += vec3(.45,.88,1.)*exp(-max(0.,nearZ-farZ)*45.);
    frag = vec4(c,0.);
}
