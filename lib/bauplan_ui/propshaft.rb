# frozen_string_literal: true

module BauplanUI
  # Holds only bauplan-ui/bauplan-ui.css, bauplan-ui/bauplan-ui.js and
  # bauplan-ui/theme.js, so an application can keep its own theme.js.
  # Opt in from config/initializers/assets.rb:
  #
  #   Rails.application.config.assets.paths << BauplanUI.asset_path
  def self.asset_path = File.join(ROOT, "vendor/assets")
end
