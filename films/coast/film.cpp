#include "film.hpp"

// Cape Ember • three continuous five-second takes of a late summer crossing.
// The boat, birds and waves share the film clock even when the camera cuts.
namespace {
constexpr C red=0xff432b, ivory=0xfff1cf, iron=0x203145, brass=0xffac35;
constexpr C lit(C c){ return c | 0x1000000; }
constexpr double tau=2*pi;
V radial(double r,double h,double a){return {r*sin(a),h,r*cos(a)};}

void lighthouse(Scene& s,double time){
    s.group=LEAD;
    auto drum=[&](double a,double b,double r,double w,C c){s.tube(Y*a,Y*b,r,w,c,24);};
    drum(2.8,3.95,2.55,2.3,0x555366);
    drum(3.95,4.22,2.28,2.28,ivory);
    auto radius=[](double h){return 2.1-.084*(h-4.2);};
    for(int i=0;i<5;++i){
        double h=4.2+1.84*i;
        drum(h,h+1.84,radius(h),radius(h+1.84),i%2?red:ivory);
        for(double angle:{.18,1.75,3.32,4.89}){
            Frame f{radial(radius(h+.9),h+.9,angle),ry(angle)*rx(-.084)};
            s.box(f,{},{.46,.94,.11},iron);
            s.box(f,{0,0,.065},{.29,.72,.04},lit(0xffbf4d));
            s.box(f,{0,-.47,.04},{.57,.09,.24},iron);
            s.box(f,{0,.10,.09},{.32,.05,.03},iron);
        }
    }
    // Corbel, gallery, brass handrail and the eight panes of the lantern.
    drum(13.4,13.9,1.36,2.02,iron);
    drum(13.86,14.04,2.08,2.08,red);
    drum(14.04,14.2,2,2,iron);
    for(int i=0;i<20;++i){
        double a=tau*i/20,b=tau*(i+1)/20;
        s.tube(radial(1.94,14.2,a),radial(1.94,15.01,a),.034,.034,iron,5);
        for(double y:{14.58,15.01})
            s.tube(radial(1.94,y,a),radial(1.94,y,b),.033,.033,y>15?brass:iron,5);
    }
    drum(14.2,14.63,1.26,1.26,iron);
    for(int i=0;i<8;++i){
        double a=tau*i/8+.39,b=a+tau/8;
        C glass=lit(cos(a+.39-time*1.3)>.58?0xfff9b7:0xffae3c);
        s.quad(radial(1.14,14.63,a),radial(1.14,14.63,b),
               radial(1.14,16.18,b),radial(1.14,16.18,a),glass);
        s.tube(radial(1.14,14.6,a),radial(1.14,16.2,a),.065,.065,iron);
    }
    drum(16.16,16.31,1.45,1.45,iron);
    drum(16.31,16.48,1.48,1.48,red);
    drum(16.48,17.23,1.47,.24,0xd23827);
    drum(17.23,18.02,.095,.04,iron);
    s.ball({},Y*17.4,{.19,.19,.19},brass);
    s.tri(Y*17.98,Y*17.65,{.93,17.83,.05*sin(time*6)},red);
}

void headland(Scene& s){
    s.group=SET;
    auto rock=[&](V p,double r,double h,int seed){
        Frame f{p,ry(seed*.8)*rz(.46*(noise(seed)-.5))};
        s.box(f,{0,h*.31,0},{2*r,1.45*h,1.63*r},seed%3?0xbc7453:0x965a48,
              {},{.64,1,.79},.17*r);
        s.box(f,{0,1.036*h,.17*r},{1.3*r,.09*r,1.3*r},seed%4?0xffb74f:0xe6983b,
              {},{.91,1,.91});
    };
    s.tube(-Y,Y*3.55,7.6,4.6,0xd68c4e,10);
    for(int i=0;i<40;++i){
        double a=i*2.4,r=5.1+noise(22+i)*4.5;
        rock({r*sin(a)-1.,-.05,r*.76*cos(a)},.8+noise(i+321)*1.5,
             (11.-r)*(.32+.43*noise(i+8)),i+14);
    }
    // A small group of coastal pines to give the tower scale.
    for(int i=0;i<11;++i){
        double h=1.9+2.2*noise(i+42);
        V p{-2.9-3.6*noise(i+7),2.3,-3+3.9*noise(i+124)};
        s.tube(p,p+Y*h,.12,.07,iron);
        for(int j=0;j<3;++j){
            V q=p+Y*(h*(.29+.19*j));
            s.tube(q,q+Y*(h*.55),h*(.30-.055*j),0,j==2?0x4b8472:0x285866,7);
        }
    }
}

double swell(double x,double z,double t){
    return .13*sin(z*1.5+t*2.4+.45*sin(x))+.085*sin(z*.74+x*.58+t*1.5);
}

void ocean(Scene& s,double t){
    s.group=GROUND;
    s.quad({-440,-.35,90},{440,-.35,90},{440,-.35,-460},{-440,-.35,-460},lit(0x207496));
    auto point=[&](int i,int j){
        double x=i*2.2+sin(j*6.82),z=j*1.05+.28*sin(i*2.3);
        return V{x,swell(x,z,t),z};
    };
    for(int i=-24;i<24;i++)for(int j=-42;j<39;j++){
        V a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);
        double light=(a.y+b.y-c.y-d.y);
        s.tri(a,b,c,lit(light>.1?0x278fad:0x146387));
        s.tri(a,c,d,lit(light>.3?0x389db1:0x1b7393));
    }
    s.group=FX;
    for(int i=1;i<980;i++){
        double x=noise(i*23)*72-29,z=42-90*noise(i*47);
        double h=swell(x,z,t)+.105,r=(.24+.54*noise(i+201))*(.65+.35*sin(t*2+i));
        C c=lit(abs(x-8+.23*(z-38))<4?0xffdd92:0x99dedb);
        s.quad({x-r,h,z},{x,h,z-.062},{x+r,h,z},{x,h,z+.062},c);
    }
}

void sky(Scene& s,double t){
    s.group=BACKDROP;
    V sun{36,17,-96};
    for(int i=0;i<36;i++){
        auto edge=[&](int n){return sun+V{8.1*cos(tau*n/36),8.1*sin(tau*n/36),0};};
        s.tri(sun,edge(i),edge(i+1),lit(0xfffbbe));
    }
    for(int i=0;i<28;i++){
        V p{noise(532+i)*225-115+.31*t,7+noise(i+11)*31,-68.-noise(i+920)*46};
        if(abs(p.x-31)<19 && p.y<29) continue;
        for(int j=0;j<4;j++)
            s.ball({},p+V{j*3.,j%2*1.1,0},{6+noise(j+i)*5,.63+noise(i*9+j)*1.35,2},
                   lit(j%2?0xffebca:0xffd1a6),{},8);
    }
    for(int i=0;i<35;i++){
        double x=noise(42+i)*232-116,h=3+noise(i+12)*13;
        if(abs(x-18)<24)h*=.24;
        s.tube({x,-1,-71.-i},{x,h*.74,-71.-i},15,1.5,0x565780,6);
    }
    for(int i=0;i<5;i++){
        V p{6+i*2.2-t*.89,12.6+.85*sin(i*2.3)+.4*sin(t),-5.-i*2.};
        for(int sign:{-1,1}){
            V mid=p+V{.42*sign,.17+.09*sin(t*4+i),0};
            V end=p+V{.96*sign,.13+.26*sin(t*4+i),-.14};
            s.tri(p,mid,p+V{0,.11,.12},lit(iron));
            s.tri(mid,end,mid+Y*.09,lit(iron));
        }
    }
}

V course(double t){
    double x=16.-.58*t,z=8.-.15*t;
    return {x,swell(x,z,t)*.65-.055,z};
}
void boat(Scene& s,double t){
    s.group=SECOND;
    Frame f{course(t),ry(-.18)*rz(.037*sin(t*1.7))};
    s.box(f,{0,.2,0},{3.1,.81,1.03},iron,{},{1.52,1,1.46});
    s.box(f,{0,.65,0},{4.72,.13,1.51},red);
    s.beam(f,{-.32,.68,0},{-.32,6.52,0},.055,.029,iron);
    auto sail=[&](V a,V b,V c,C color){
        V mid=(a+b+c)*(1./3)+Z*.44;
        s.tri(f(a),f(b),f(mid),color);
        s.tri(f(a),f(mid),f(c),color);
        s.tri(f(c),f(mid),f(b),color);
    };
    sail({-.18,6.24,0},{-.18,1.06,0},{2.23,1.16,0},ivory);
    sail({-.46,5.86,0},{-2.26,.96,0},{-.46,1.13,0},0xff8c3b);
    s.tri(f({-.32,6.5,0}),f({-.32,6.13,0}),f({.68,6.32,0}),lit(red));
    for(int i=0;i<28;++i){
        double x=2.+noise(i+1)*3.2;
        V p=f({x,0,(i%2?1:-1)*(.62+.2*x)});
        p.y=swell(p.x,p.z,t)+.05;
        s.tri(p-X*.64,p+X*.51,p+Z*.12,lit(0xfff0ce));
    }
}

void passage(Scene& s,Beat& t){
    const double u=t.u;
    if(t.shot==0) s.camera({8-14*u,6.2+5.4*u,38.-8*u},{6.7-1.2*u,8.9-1.2*u,0},31-4*u);
    if(t.shot==1) s.camera({17.-8*u,2.75+2*u,19.65+3.4*u},mix(course(t.seconds),V{0,7,0},.34)+Y*1.38,27);
    if(t.shot==2) s.camera({-14+22*u,11+6*u,14+6*sin(pi*u)},{1.1,14.2+.34*u,0},39);
    s.high={25,131,199};s.low={255,174,124};s.sun={.84,.49,.53};s.farFog=173;
    t.shadows=false;
    sky(s,t.seconds);ocean(s,t.seconds);headland(s);
    if(!s.empty){lighthouse(s,t.seconds);boat(s,t.seconds);}
}
}

const Film film{24,{{"Approach the cape",120,passage},
                    {"Alongside the sail",120,passage},
                    {"Over the lantern",120,passage}}};
