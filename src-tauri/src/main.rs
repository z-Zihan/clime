#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    thermal_sentinel_lib::run();
}
