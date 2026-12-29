cmake_minimum_required(VERSION 3.22.1)
project(logvar)
include_directories(libnode/include/node)
add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES IMPORTED_LOCATION ${CMAKE_SOURCE_DIR}/libnode/bin/${ANDROID_ABI}/libnode.so)
add_library(logvar_native SHARED src/main/cpp/logvar_native.cpp)
find_library(log-lib log)
target_link_libraries(logvar_native node ${log-lib})

# The compatibility layer loads this add-on on demand. The existing Node
# launcher deliberately has no hard dependency on a successful Rust load.
add_library(logvar_engine SHARED IMPORTED)
set_target_properties(logvar_engine PROPERTIES IMPORTED_LOCATION
    "${CMAKE_SOURCE_DIR}/../rust-engine/target/aarch64-linux-android/release/liblogvar_engine.so")
add_library(logvar_processing SHARED src/main/cpp/rust_processing.c)
target_link_libraries(logvar_processing node logvar_engine)
target_link_options(logvar_processing PRIVATE "-Wl,-z,max-page-size=16384")
target_link_options(logvar_native PRIVATE "-Wl,-z,max-page-size=16384")
