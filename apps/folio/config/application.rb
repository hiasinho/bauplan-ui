require_relative "boot"

require "rails"
require "active_model/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "rails/test_unit/railtie"

Bundler.require(*Rails.groups)

abort "Folio is a local demo with named accounts and no passwords. It runs in development and test only." unless Rails.env.local?

module Folio
  class Application < Rails::Application
    config.load_defaults 8.1
    config.session_store :cookie_store, key: "_folio_session", same_site: :lax
    config.generators.system_tests = nil
    config.action_view.field_error_proc = ->(html, _) { html }
  end
end
