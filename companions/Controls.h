// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace companions {
enum Kind { Answer, Break, Glass, Midnight, Pocket, Echo, Side, Velvet, Total };
constexpr int count = 3;
struct Control {
    const char *name, *symbol, *unit;
    float minimum, maximum, initial;
    bool integer = false;
};
inline constexpr Control specs[Total][count] = {
    {{"Phrase","phrase","beats",1,8,4,true}, {"Shift","shift","st",-12,12,12,true}, {"Reply","reply","%",0,100,80}},
    {{"Drums","drums","dB",-48,0,-8}, {"Bass","bass","dB",-48,0,-9}, {"Swing","swing","%",0,75,16}},
    {{"Minor","minor","",0,1,0,true}, {"Release","release","ms",50,900,325}, {"Swing","swing","%",0,75,0}},
    {{"Hold","hold","beats",1,8,4,true}, {"Minor","minor","",0,1,0,true}, {"Spread","spread","%",0,100,45}},
    {{"Swing","swing","%",0,75,0}, {"Human","human","%",0,100,25}, {"Kit","kit","",1,2,1,true}},
    {{"Steps","steps","1/16",1,32,16,true}, {"Return","feedback","%",0,85,0}, {"Wet","wet","%",0,100,45}},
    {{"Pan","pan","%",-100,100,35}, {"Trim","trim","dB",-12,0,-3}, {"Width","width","%",0,200,100}},
    {{"Cutoff","cutoff","Hz",1000,18000,6500}, {"Room","room","%",0,60,24}, {"Decay","decay","s",.2f,6,1.6f}}
};
struct Settings {
    float a, b, c;
    explicit Settings(Kind k): a(specs[k][0].initial), b(specs[k][1].initial), c(specs[k][2].initial) {}
    Settings(float x,float y,float z): a(x), b(y), c(z) {}
};
struct Stereo { float l=0, r=0; };
inline float db(float d) { return std::pow(10.f,.05f*d); }
inline float rateFor(double hz) { return hz >= 8000 && hz <= 768000 ? float(hz) : 48000.f; }
inline double tempoFor(double bpm) { return bpm >= 20 && bpm <= 400 ? bpm : 120.; }
inline float clean(float x) { return std::isfinite(x) && std::fabs(x)>1.e-18f ? x : 0.f; }
} // namespace companions
