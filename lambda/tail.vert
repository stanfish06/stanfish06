#version 330
uniform vec2 head,res;
uniform vec3 axis;
uniform float focal,neck,tip,travel,turn;
in vec3 position,normal;
in vec3 param;
out vec3 n,p;
out vec2 data;

void main(){
    vec3 right = normalize(vec3(axis.y,-axis.x,0.));
    mat3 basis = mat3(right,cross(right,axis),axis);
    vec3 v = position;
    vec3 N = normal;
    float u = clamp((v.z-neck)/(tip-neck),0.,1.);
    // Translate both ends rigidly and compress along the intervening rings.
    v.z -= travel*u;
    if (u>0. && u<1.) N.z /= 1.-travel/(tip-neck);
    if (param.z>0.) {
        mat2 rotation = mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
        v.xy = rotation*v.xy;
        N.xy = rotation*N.xy;
    }
    p = basis*v;
    n = basis*N;
    data = param.xy;
    float w = 1.-p.z/focal;
    gl_Position = vec4(2.*(head*w+p.xy)/res-w, -p.z*w/1024., w);
}
