fn main() {
    // The software renderer keeps memory low: no GPU context, no texture atlas.
    let config = slint_build::CompilerConfiguration::new().with_style("fluent-dark".into());
    slint_build::compile_with_config("ui/app.slint", config).unwrap();
    // Embed the app icon (and version info) into the .exe so Explorer, the taskbar and Alt+Tab show it.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("installer/icon.ico");
        res.set("ProductName", "Ambient Player");
        res.set("FileDescription", "Ambient Player");
        res.compile().expect("embed icon");
    }
}
