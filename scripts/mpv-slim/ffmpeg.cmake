# Playback-only FFmpeg override for ejFlix on Windows:
# - Keeps all built-in decoders, demuxers, parsers, bsfs, protocols and D3D11VA/DXVA2 hwaccels,
#   plus dav1d (AV1), Opus, Vorbis, OpenSSL (HTTPS/HLS), libxml2 (DASH), libsoxr, lcms2, zlib, bzip2.
# - Drops all encoders, muxers, capture/output devices, CLI binaries, postproc and external
#   encoders (x264, x265, svtav1, aom, vpx, webp, jxl, lame, vapoursynth, bluray/dvd, etc.).
# - Enables only the libavfilter filters ejFlix and mpv actually use (dynaudnorm night mode,
#   multiview mosaic scale/pad/setsar/hstack/vstack, deinterlacing and graph plumbing).
ExternalProject_Add(ffmpeg
    DEPENDS
        zlib
        bzip2
        openssl
        libxml2
        dav1d
        opus
        vorbis
        libsoxr
        lcms2
    GIT_REPOSITORY https://github.com/FFmpeg/FFmpeg.git
    SOURCE_DIR ${SOURCE_LOCATION}
    GIT_CLONE_FLAGS "--sparse --filter=tree:0"
    GIT_CLONE_POST_COMMAND "sparse-checkout set --no-cone /* !tests/ref/fate"
    UPDATE_COMMAND ""
    CONFIGURE_COMMAND ${EXEC} CONF=1 <SOURCE_DIR>/configure
        --cross-prefix=${TARGET_ARCH}-
        --prefix=${MINGW_INSTALL_PREFIX}
        --arch=${TARGET_CPU}
        --target-os=mingw32
        --pkg-config-flags=--static
        --enable-cross-compile
        --enable-runtime-cpudetect
        --enable-gpl
        --enable-version3
        --enable-small
        --disable-debug
        --disable-doc
        --disable-programs
        --disable-avdevice
        --disable-postproc
        --disable-encoders
        --disable-muxers
        --disable-devices
        --disable-filters
        --enable-filter=dynaudnorm,scale,pad,setsar,hstack,vstack,format,aformat,aresample,null,anull,buffer,buffersink,abuffer,abuffersink,fps,transpose,hflip,vflip,crop,yadif
        --enable-d3d11va
        --enable-dxva2
        --enable-zlib
        --enable-bzlib
        --enable-openssl
        --enable-libxml2
        --enable-libdav1d
        --enable-libopus
        --enable-libvorbis
        --enable-libsoxr
        --enable-lcms2
        --disable-vaapi
        --disable-vdpau
        --disable-videotoolbox
        ${ffmpeg_lto}
        --extra-cflags='-Wno-error=int-conversion'
        "--extra-libs='${ffmpeg_extra_libs}'"
    BUILD_COMMAND ${MAKE}
    INSTALL_COMMAND ${MAKE} install
    LOG_DOWNLOAD 1 LOG_UPDATE 1 LOG_CONFIGURE 1 LOG_BUILD 1 LOG_INSTALL 1
)

force_rebuild_git(ffmpeg)
cleanup(ffmpeg install)
