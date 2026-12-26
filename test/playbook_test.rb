# frozen_string_literal: true
require "minitest/autorun"
require "action_view"
require "action_view/helpers"
require "active_model"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class PlaybookTest < Minitest::Test
  class Review
    include ActiveModel::Model
    def self.model_name = ActiveModel::Name.new(self, nil, "Review")
    attr_accessor :room_id, :summary, :needs_visit, :visit_on
  end

  def test_application_playbook_renders_and_targets_the_bound_switch
    template = File.read(File.expand_path("../docs/APPLICATIONS.md", __dir__))[/```erb\n(.*?)\n```/m, 1]
    view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    def view.project_reviews_path(project) = "/projects/#{project.id}/reviews"
    room = Struct.new(:id, :name).new(8, "Kitchen")
    project = Struct.new(:id, :name, :rooms).new(4, "Annex", [room])
    view.assign(project: project, review: Review.new(room_id: 8, summary: "Check sink"))
    result = Nokogiri::HTML5.fragment(view.render(inline: template))
    form = result.at_css('form[data-preserve-draft=true]')
    assert_equal "/projects/4/reviews", form["action"]
    assert_equal "Kitchen", form.at_css("option[selected]").text
    assert_equal "Check sink", form.at_css("textarea").text
    assert_equal "review[needs_visit]", form.at_css("#review_needs_visit")["name"]
    assert_equal "review[visit_on]", form.at_css("fieldset input")["name"]
  end
end
