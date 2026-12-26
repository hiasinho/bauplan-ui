Gem::Specification.new do |s|
  s.name = "timbre_ui"
  s.version = "1.1.0"
  s.homepage = "https://github.com/hiasinho/timbre-ui"
  s.summary = "Contract-driven interface components for Rails"
  s.authors = ["Timbre UI"]
  s.files = Dir["lib/**/*", "assets/**/*", "catalog/*.json", "licenses/Lucide.txt", "README.md", "DESIGN.md", "contract.json", "examples/catalog.json", "examples/settings.json", "examples/extension.*", "bin/timbre", "AGENT.md"].select { |p| File.file?(p) }
  s.executables = ["timbre"]
  s.required_ruby_version = ">= 3.2"
  s.add_dependency "phlex", "~> 2.4"
end
