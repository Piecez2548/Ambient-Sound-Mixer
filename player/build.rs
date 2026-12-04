fn main() {
    // The software renderer keeps memory low: no GPU context, no texture atlas.
    let config = slint_build::CompilerConfiguration::new().with_style("fluent-dark".into());
    slint_build::compile_with_config("ui/app.slint", config).unwrap();
    #[cfg(windows)]
    {
        // (icon embedding could go here)
    }
}
