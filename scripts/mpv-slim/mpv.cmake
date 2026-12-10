# Slim mpv.exe override for ejFlix on Windows:
# - Keeps --vo=gpu (D3D11 + OpenGL/ANGLE fallback, HDR colorspace hint & peak compute),
#   --hwdec=d3d11va / d3d11va-copy, --ao=wasapi, libass subtitles + uchardet, named-pipe IPC.
# - Drops Lua, JavaScript, VapourSynth, DVD/Blu-ray, CDDA, Rubberband, OpenAL, SDL2, Vulkan,
#   libarchive, libcurl, sixel, subrandr, zimg, libmpv shared library, docs and debug symbols.
ExternalProject_Add(mpv
    DEPENDS
        angle-headers
        ffmpeg
        fribidi
        lcms2
        libass
        libiconv
        uchardet
        shaderc
        libplacebo
        spirv-cross
    GIT_REPOSITORY https://github.com/mpv-player/mpv.git
    SOURCE_DIR ${SOURCE_LOCATION}
    GIT_CLONE_FLAGS "--filter=tree:0"
    UPDATE_COMMAND ""
    CONFIGURE_COMMAND ${EXEC} CONF=1 meson setup <BINARY_DIR> <SOURCE_DIR>
        --prefix=${MINGW_INSTALL_PREFIX}
        --libdir=${MINGW_INSTALL_PREFIX}/lib
        --cross-file=${MESON_CROSS}
        --default-library=static
        --prefer-static
        -Ddebug=false
        -Db_ndebug=true
        -Doptimization=s
        -Db_lto=true
        ${mpv_lto_mode}
        -Dcplayer=true
        -Dlibmpv=false
        -Dpdf-build=disabled
        -Dhtml-build=disabled
        -Dmanpage-build=disabled
        -Dlua=disabled
        -Djavascript=disabled
        -Dvapoursynth=disabled
        -Dlibarchive=disabled
        -Dlibbluray=disabled
        -Ddvdnav=disabled
        -Dcdda=disabled
        -Drubberband=disabled
        -Dopenal=disabled
        -Dsdl2-gamepad=disabled
        -Dsdl2-audio=disabled
        -Dsdl2-video=disabled
        -Dvulkan=disabled
        -Dsixel=disabled
        -Dsubrandr=disabled
        -Dlibcurl=disabled
        -Dlibavdevice=disabled
        -Dzimg=disabled
        -Djpeg=disabled
        -Ddirect3d=disabled
        -Dd3d11=enabled
        -Dshaderc=enabled
        -Dspirv-cross=enabled
        -Dlcms2=enabled
        -Duchardet=enabled
        -Dwasapi=enabled
        ${mpv_gl}
        -Dc_args='-Wno-error=int-conversion'
    BUILD_COMMAND ${EXEC} LTO_JOB=1 ninja -C <BINARY_DIR>
    INSTALL_COMMAND ""
    LOG_DOWNLOAD 1 LOG_UPDATE 1 LOG_CONFIGURE 1 LOG_BUILD 1 LOG_INSTALL 1
)

ExternalProject_Add_Step(mpv strip-binary
    DEPENDEES build
    COMMAND ${EXEC} ${TARGET_ARCH}-strip --strip-all <BINARY_DIR>/mpv.exe
    COMMENT "Stripping slim mpv binary"
)

ExternalProject_Add_Step(mpv copy-binary
    DEPENDEES strip-binary
    COMMAND ${CMAKE_COMMAND} -E make_directory ${CMAKE_BINARY_DIR}/mpv-slim
    COMMAND ${CMAKE_COMMAND} -E copy <BINARY_DIR>/mpv.exe ${CMAKE_BINARY_DIR}/mpv-slim/mpv.exe
    COMMENT "Copying slim mpv.exe"
)

force_rebuild_git(mpv)
force_meson_configure(mpv)
cleanup(mpv copy-binary)
