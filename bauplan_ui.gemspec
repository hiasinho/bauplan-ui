Gem::Specification.new do |s|
  s.name = "bauplan_ui"
  s.version = "2.10.0"
  s.homepage = "https://github.com/hiasinho/bauplan-ui"
  s.summary = "Contract-driven interface components for Rails"
  s.authors = ["BauplanUI"]
  s.files = Dir["lib/**/*", "assets/**/*", "vendor/assets/bauplan-ui/*", "catalog/*.json", "licenses/Lucide.txt", "README.md", "DESIGN.md", "contract.json", "examples/catalog.json", "examples/settings.json", "examples/extension.*", "examples/decision_dialog.rb", "examples/project_icon.rb", "examples/revision_board.*", "tools/preview*.mjs", "tools/focus.mjs",
    "stylelint/{index.mjs,package.json,tokens.json,README.md}", "stylelint/lib/**/*.mjs", "docs/COMPONENTS.md", "bin/bauplan-ui", "AGENT.md", "docs/APPLICATIONS.md", "skills/bauplan-ui/SKILL.md"].select { |p| File.file?(p) }
  s.executables = ["bauplan-ui"]
  s.required_ruby_version = ">= 3.2"
  s.add_dependency "phlex", "~> 2.4"
end
