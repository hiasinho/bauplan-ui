# frozen_string_literal: true

# Run separately: bundle exec ruby test/choice_capybara.rb
ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "minitest/autorun"
require "rails"
require "action_controller/railtie"
require "active_model"
require "capybara/minitest"
require "selenium-webdriver"
require_relative "../lib/bauplan_ui"

class ChoiceApp < Rails::Application
  config.load_defaults 8.1
  config.eager_load = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
end

root = Dir.mktmpdir("bauplan-ui-choices-")
Minitest.after_run { FileUtils.remove_entry(root) }
ChoiceApp.config.root = root
ChoiceApp.routes.append do
  resources :reviews, only: [:new, :create]
  get "/favicon.ico", to: ->(_) { [204, {}, []] }
end
ChoiceApp.initialize!

class Review
  include ActiveModel::Model
  attr_accessor :share, :notify, :wing, :archive
end

class ReviewsController < ActionController::Base
  def new
    render inline: <<~ERB
      <!doctype html>
      <style><%= raw BauplanUI.asset('css') %></style>
      <body class="bpu">
      <%= form_with model: Review.new, builder: BauplanUI::FormBuilder do |f| %>
        <%= f.checkbox :share, label: 'Share drawings',
              hint: ['See ', {label: ['sharing ', {strong: 'policy'}], href: '#sharing'}] %>
        <%= f.switch :notify, label: 'Notify reviewers',
              hint: ['Read ', {label: 'delivery notes', href: '#delivery'}] %>
        <%= f.radio_group :wing, label: 'Wing', variant: :card,
              options: [{value: 'west', label: 'West studio'}, {value: 'east', label: 'East studio'}] %>
        <%= f.bauplan_ui ui: :segments, name: 'review[quality]', label: 'Drawing quality',
              value: 'draft', options: {'draft' => 'Draft', 'print' => 'Print'} %>
        <%= f.checkbox :archive, label: 'Archive plans', disabled: true %>
        <%= f.bauplan_ui ui: :toggle, name: 'review[pin]', label: 'Pin plan', icon: 'pin', icon_only: true %>
        <%= f.bauplan_ui ui: :toggle_group, name: 'review[side]', label: 'Elevation', value: 'n',
              options: [{value: 'n', label: 'North'}, {value: 's', label: 'South'}] %>
        <%= f.bauplan_ui ui: :toggle_group, name: 'review[layers][]', label: 'Layers', type: :multiple,
              options: [{value: 'a', label: 'Axes'}, {value: 'b', label: 'Beams'}] %>
        <%= f.bauplan_ui ui: :questionnaire, name: 'survey', title: 'Site check', mode: :list,
              questions: [{id: 'phase', prompt: 'Phase', options: {'c' => 'Concept', 'd' => 'Detail'}},
                          {id: 'trade', prompt: 'Trades', multiple: true,
                           options: {'g' => 'Glazing', 't' => 'Timber'}}] %>
        <%= f.submit 'Save review' %>
      <% end %>
      </body>
    ERB
  end

  def create
    fields = params.require(:review)
    render plain: [fields.values_at(:share, :notify, :wing, :quality).join('/'),
                   fields.values_at(:pin, :side, :layers).join('/'),
                   params.fetch(:survey, {}).values_at(:phase, :trade).join('/')].join(' ')
  end
end

Capybara.app = ChoiceApp
Capybara.server = :puma, {Silent: true}
Capybara.register_driver :choice_chrome do |app|
  options = Selenium::WebDriver::Chrome::Options.new(args: %w[--headless --disable-dev-shm-usage])
  options.binary = ENV.fetch('CHROME', '/usr/bin/google-chrome')
  Capybara::Selenium::Driver.new(app, browser: :chrome, options: options)
end
Capybara.default_driver = :choice_chrome

class ChoiceCapybaraTest < Minitest::Test
  include Capybara::DSL
  include Capybara::Minitest::Assertions

  def test_toggles_submit_through_the_native_controls
    visit '/reviews/new'
    check 'Pin plan'
    choose 'South'
    assert_unchecked_field 'North'
    check 'Axes'
    check 'Beams'
    uncheck 'Axes'
    assert_saved '1/s/b'
  end

  def test_questionnaire_answers_are_visible_form_controls
    visit '/reviews/new'
    choose 'Concept'
    choose 'Detail'
    assert_unchecked_field 'Concept'
    check 'Glazing'
    check 'Timber'
    assert_saved 'd/g/t'
  end

  def test_native_choices_by_visible_label
    visit '/reviews/new'
    assert_button 'Save review'
    check 'Share drawings'
    # Don't pass accidentally with the stylesheet missing and unstyled browser checkboxes.
    assert_equal 'none', find_field('Share drawings').style('appearance')['appearance']
    check 'Notify reviewers'
    choose 'West studio'
    choose 'East studio'
    assert_checked_field 'Draft'
    choose 'Print'
    assert_unchecked_field 'Draft'
    assert_checked_field 'Print'
    click_link 'sharing policy'
    assert_current_path %r{/reviews/new#sharing\z}, url: true
    click_link 'delivery notes'
    assert_current_path %r{/reviews/new#delivery\z}, url: true
    assert_checked_field 'Share drawings'
    assert_checked_field 'Notify reviewers'
    assert_unchecked_field 'West studio'
    assert_checked_field 'East studio'
    assert_unchecked_field 'Archive plans', disabled: true
    uncheck 'Notify reviewers'
    assert_saved '1/0/east/print'
  end

  private

  def assert_saved(values)
    click_button 'Save review'
    # Wait for the POST navigation before asking Chrome for the new document's text.
    assert_current_path '/reviews'
    assert_text values
  end
end
