#version 330
uniform sampler2D image, surface, scattering;
uniform float haloStrength;
uniform float grain;
in vec2 uv;
out vec4 frag;
// A screen-space threshold keeps the pattern stationary during the loop.
float bayer(ivec2 pixel) {
    const int ranks[16] = int[16](0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5);
    return (float(ranks[(pixel.y%4)*4+pixel.x%4])+.5)/16.;
}

float noiseAt(vec2 p) {
    vec3 h = fract(p.xyx * vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
}

vec3 textureFinish(vec3 color, float solid, float clear) {
    vec2 px = floor(gl_FragCoord.xy);
    float n = noiseAt(px);
    float threshold = bayer(ivec2(px));

    vec2 offset = (uv-.5)*vec2(1.3,1.65);
    float falloff = exp(-2.*dot(offset,offset));
    float paper = (.011+.032*falloff)*(.32+1.36*n);
    float background = floor(paper*26.+threshold)/26.;

    // Round in display space to keep the dark facets distinct.
    float jitter = .066*(n-.5);
    vec3 silver = floor((color+jitter)*7.+threshold)/7.;
    vec3 finish = mix(color+background,mix(color,silver,.67),solid);
    return mix(color,finish,grain*(1.-clear));
}

void main(){
    vec4 scene=texture(image,uv);
    vec3 c=mix(scene.rgb,textureLod(image,uv,2.65).rgb,.84*scene.a);
    for (int i=2;i<=7;i++){
        vec3 blurred=textureLod(image,uv,float(i)).rgb;
        c+=max(blurred-.012,0.)*(.102-.011*float(i));
    }
    vec4 material = texture(surface,uv);
    // Preserve the contrast of the clear window and the brushed metal.
    float solid = smoothstep(0.,.001,material.g);
    float clear = sqrt(max(0.,-material.a));
    c += haloStrength*texture(scattering,uv).r*(1.-.94*solid)*(1.-clear);
    vec3 color=pow(1.-exp(-max(c,0.)),vec3(1./2.2));
    if (grain>0.) color=textureFinish(color,solid,clear);
    frag=vec4(color,1.);
}
