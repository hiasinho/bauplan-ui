require_relative "boot"
require "rails"
require "active_support/core_ext/integer/time"
require "active_model/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "rails/test_unit/railtie"

Bundler.require(*Rails.groups)

module Toolroom
  class Application < Rails::Application
    config.load_defaults 8.1
    config.time_zone = ENV.fetch("TOOLROOM_TIME_ZONE", "Europe/London")
    config.filter_parameters += %i[password email phone notes]
    config.session_store :cookie_store, key: "_toolroom_session", expire_after: 12.hours
    config.action_controller.include_all_helpers = false
    config.public_file_server.enabled = true
  end
end
