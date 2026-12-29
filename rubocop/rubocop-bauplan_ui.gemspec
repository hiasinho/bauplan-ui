Gem::Specification.new do |s|
  s.name = "rubocop-bauplan_ui"
  s.version = "2.10.0"
  s.homepage = "https://github.com/hiasinho/bauplan-ui"
  s.summary = "RuboCop checks for literal BauplanUI nodes"
  s.authors = ["BauplanUI"]
  s.files = Dir["lib/**/*.rb", "config/default.yml", "README.md", base: __dir__]
  s.metadata["default_lint_roller_plugin"] = "RuboCop::BauplanUI::Plugin"
  s.required_ruby_version = ">= 3.2"
  s.add_dependency "bauplan_ui", "= #{s.version}"
  s.add_dependency "lint_roller", "~> 1.1"
  s.add_dependency "rubocop", ">= 1.72", "< 2"
end
